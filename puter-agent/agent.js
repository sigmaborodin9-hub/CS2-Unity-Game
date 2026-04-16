#!/usr/bin/env node

/**
 * Puter Agent - CLI интерфейс для работы с AI через Puter.com
 * Создание, редактирование и удаление файлов через команды
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const readlineSync = require('readline-sync');
const { spawn } = require('child_process');

// Импорт модулей
const Logger = require('./lib/logger');
const FileParser = require('./lib/fileParser');
const FileManager = require('./lib/fileManager');
const RetryHandler = require('./lib/retry');

// Загрузка конфигурации
const configPath = path.join(__dirname, 'config.json');
const CONFIG = JSON.parse(fs.readFileSync(configPath, 'utf8'));

// Инициализация логгера
const logger = new Logger(CONFIG.logging);

// ASCII баннер
const banner = `
${chalk.cyan('╔═══════════════════════════════════════════════════════════╗')}
${chalk.cyan('║')}           ${chalk.bold.white('🤖 PUTER AI AGENT')}                    ${chalk.cyan('║')}
${chalk.cyan('║')}     ${chalk.gray('AI-помощник для работы с файлами через Puter.com')}    ${chalk.cyan('║')}
${chalk.cyan('╚═══════════════════════════════════════════════════════════╝')}
`;

class PuterAgent {
    constructor() {
        this.config = CONFIG;
        this.logger = logger;
        this.fileParser = new FileParser();
        this.fileManager = new FileManager(CONFIG.agent, this.logger);
        this.retryHandler = new RetryHandler({
            maxRetries: CONFIG.ai.maxRetries,
            timeout: CONFIG.ai.timeout
        });
        
        this.currentDir = '';
        this.isRunning = true;
        this.bridgeUrl = null;
        this.lastResponse = null;
    }
    
    /**
     * Показать баннер при запуске
     */
    showBanner() {
        console.log(banner);
        this.logger.info(`Версия: ${CONFIG.agent.version}`);
        this.logger.info(`Рабочая директория: ${this.fileManager.getWorkspace()}`);
        console.log();
    }
    
    /**
     * Открыть bridge.html в браузере
     */
    async launchBridge() {
        const bridgePath = path.join(__dirname, 'bridge.html');
        const fileUrl = `file://${bridgePath}`;
        this.bridgeUrl = fileUrl;
        
        this.logger.info('Запуск Puter Bridge в браузере...');
        console.log(chalk.yellow('\n⚠️  ВАЖНО: Откройте bridge.html на сайте puter.com'))
        console.log(chalk.yellow('   или используйте локальный файл в браузере с доступом к Puter\n'));
        
        try {
            // Попытка открыть в браузере по умолчанию
            if (process.platform === 'win32') {
                spawn('cmd', ['/c', 'start', fileUrl], { detached: true });
            } else if (process.platform === 'darwin') {
                spawn('open', [fileUrl], { detached: true });
            } else {
                spawn('xdg-open', [fileUrl], { detached: true });
            }
            this.logger.info('Браузер запущен');
        } catch (err) {
            this.logger.warn(`Не удалось автоматически открыть браузер: ${err.message}`);
        }
        
        console.log(chalk.blue(`📁 Путь к файлу: ${bridgePath}`));
        console.log(chalk.blue(`🌐 URL: ${fileUrl}\n`));
        
        // Ждем подтверждения что пользователь открыл bridge
        if (CONFIG.browser.autoLaunch) {
            console.log(chalk.gray('Убедитесь что Puter Bridge открыт в браузере...'));
            await this.retryHandler.constructor.sleep(2000);
        }
    }
    
    /**
     * Отправка запроса к AI через файловую очередь
     */
    async sendToAI(prompt) {
        const queueDir = path.join(__dirname, 'queue');
        const requestFile = path.join(queueDir, 'request.json');
        const responseFile = path.join(queueDir, 'response.json');
        
        // Создаем директорию очереди если не существует
        if (!fs.existsSync(queueDir)) {
            fs.mkdirSync(queueDir, { recursive: true });
        }
        
        // Создаем запрос
        const request = {
            id: Date.now(),
            prompt: prompt,
            timestamp: Date.now(),
            model: CONFIG.ai.model
        };
        
        this.logger.debug(`Отправка запроса: ${prompt.substring(0, 50)}...`);
        
        // Записываем запрос
        fs.writeFileSync(requestFile, JSON.stringify(request, null, 2), 'utf8');
        
        // Сигнал для bridge (через localStorage в同一 браузере)
        // В реальном сценарии bridge должен polling этот файл
        
        // Ожидаем ответ с таймаутом
        const startTime = Date.now();
        const timeout = CONFIG.ai.timeout;
        
        console.log(chalk.cyan('⏳ Думаю...'));
        
        while (Date.now() - startTime < timeout) {
            await this.retryHandler.constructor.sleep(1000);
            
            // Проверяем наличие ответа
            if (fs.existsSync(responseFile)) {
                try {
                    const response = JSON.parse(fs.readFileSync(responseFile, 'utf8'));
                    
                    if (response.status === 'success') {
                        // Очищаем файлы очереди
                        fs.unlinkSync(requestFile);
                        fs.unlinkSync(responseFile);
                        
                        this.lastResponse = response.response;
                        return response.response;
                    } else if (response.status === 'error') {
                        fs.unlinkSync(requestFile);
                        fs.unlinkSync(responseFile);
                        throw new Error(response.error);
                    }
                } catch (err) {
                    // Файл может быть поврежден при записи, ждем еще
                }
            }
            
            // Показываем прогресс каждые 10 секунд
            const elapsed = Math.round((Date.now() - startTime) / 1000);
            if (elapsed % 10 === 0 && elapsed > 0) {
                console.log(chalk.gray(`   Прошло ${elapsed}с...`));
            }
        }
        
        // Таймаут
        throw new Error(`Таймаут ожидания ответа (${timeout / 1000}с)`);
    }
    
    /**
     * Обработка запроса с повторами
     */
    async askAI(prompt) {
        return await this.retryHandler.execute(() => this.sendToAI(prompt));
    }
    
    /**
     * Обработка команды /create
     */
    async handleCreate(description) {
        if (!description) {
            console.log(chalk.red('❌ Укажите описание файлов для создания'));
            console.log(chalk.gray('Пример: /create создай HTML страницу с формой контакта'));
            return;
        }
        
        const prompt = `Создай файлы согласно описанию: ${description}
        
Используй формат для обозначения файлов:
=== FILE: путь/к/файлу ===
содержимое файла
===

Важно:
- Создавай только необходимые файлы
- Используй UTF-8 кодировку
- Включай полное содержимое файлов`;

        try {
            const response = await this.askAI(prompt);
            console.log(chalk.green('\n📝 Ответ AI:\n'));
            console.log(response);
            
            // Парсим файлы из ответа
            const files = this.fileParser.parseFiles(response);
            
            if (files.length > 0) {
                console.log(chalk.cyan(`\n📁 Найдено файлов: ${files.length}`));
                files.forEach(f => console.log(chalk.gray(`   - ${f.name}`)));
                
                // Создаем файлы
                console.log(chalk.yellow('\n⏳ Создание файлов...'));
                const stats = this.fileManager.createFiles(files);
                
                console.log(chalk.green(`\n✅ Создано: ${stats.success}/${stats.total}`));
                if (stats.failed > 0) {
                    console.log(chalk.red(`❌ Ошибок: ${stats.failed}`));
                    stats.errors.forEach(e => console.log(chalk.red(`   - ${e.name}: ${e.error}`)));
                }
            } else {
                console.log(chalk.yellow('⚠️  Файлы не найдены в ответе AI'));
            }
        } catch (err) {
            this.logger.error(`Ошибка создания: ${err.message}`);
            console.log(chalk.red(`\n❌ Ошибка: ${err.message}`));
        }
    }
    
    /**
     * Обработка команды /edit
     */
    async handleEdit(args) {
        if (!args || args.length < 2) {
            console.log(chalk.red('❌ Usage: /edit <файл> <изменения>'));
            console.log(chalk.gray('Пример: /edit script.js добавь функцию hello()'));
            return;
        }
        
        const filename = args[0];
        const changes = args.slice(1).join(' ');
        
        // Проверяем существование файла
        const content = this.fileManager.readFile(filename);
        if (!content) {
            console.log(chalk.yellow(`⚠️  Файл "${filename}" не найден. Будет создан новый.`));
        }
        
        const prompt = `Редактирую файл: ${filename}
Текущее содержимое:
${content || '(файл не существует)'}

Внеси изменения: ${changes}

Верни ПОЛНОЕ обновленное содержимое файла в формате:
=== FILE: ${filename} ===
обновленное содержимое
===`;

        try {
            const response = await this.askAI(prompt);
            
            // Парсим файлы
            const files = this.fileParser.parseFiles(response);
            const targetFile = files.find(f => f.name.includes(filename));
            
            if (targetFile) {
                console.log(chalk.yellow('\n⏳ Сохранение изменений...'));
                const success = this.fileManager.editFile(targetFile.name, targetFile.content);
                
                if (success) {
                    console.log(chalk.green(`✅ Файл "${targetFile.name}" обновлен`));
                } else {
                    console.log(chalk.red(`❌ Ошибка обновления файла`));
                }
            } else {
                console.log(chalk.yellow('⚠️  AI не вернул файл в ожидаемом формате'));
                console.log(chalk.gray('Ответ AI:'));
                console.log(response);
            }
        } catch (err) {
            this.logger.error(`Ошибка редактирования: ${err.message}`);
            console.log(chalk.red(`\n❌ Ошибка: ${err.message}`));
        }
    }
    
    /**
     * Обработка команды /ask
     */
    async handleAsk(question) {
        if (!question) {
            console.log(chalk.red('❌ Задайте вопрос'));
            return;
        }
        
        const prompt = `${question}
        
Отвечай подробно, но НЕ создавай файлы если явно не попросят.`;

        try {
            const response = await this.askAI(prompt);
            console.log(chalk.green('\n🤖 Ответ AI:\n'));
            console.log(response);
            this.lastResponse = response;
        } catch (err) {
            this.logger.error(`Ошибка запроса: ${err.message}`);
            console.log(chalk.red(`\n❌ Ошибка: ${err.message}`));
        }
    }
    
    /**
     * Обработка команды /ls
     */
    handleList(dirPath = '') {
        const items = this.fileManager.listFiles(dirPath);
        
        if (items.length === 0) {
            console.log(chalk.gray('Папка пуста'));
            return;
        }
        
        console.log(chalk.cyan(`\n📁 Содержимое ${dirPath || '.'}:`));
        console.log(chalk.gray('─'.repeat(50)));
        
        // Сначала директории
        const dirs = items.filter(i => i.isDirectory);
        dirs.forEach(d => {
            console.log(chalk.blue(`   📂 ${d.name}/`));
        });
        
        // Затем файлы
        const files = items.filter(i => !i.isDirectory);
        files.forEach(f => {
            console.log(chalk.white(`   📄 ${f.name}`));
        });
        
        console.log(chalk.gray('─'.repeat(50)));
        console.log(chalk.gray(`Всего: ${dirs.length} папок, ${files.length} файлов\n`));
    }
    
    /**
     * Обработка команды /cd
     */
    handleCd(dirPath) {
        if (!dirPath) {
            this.currentDir = '';
            console.log(chalk.gray('Переход в корень рабочей директории'));
            return;
        }
        
        if (this.fileManager.directoryExists(dirPath)) {
            this.currentDir = dirPath;
            console.log(chalk.green(`✅ Переход в: ${dirPath}`));
        } else {
            console.log(chalk.red(`❌ Директория не найдена: ${dirPath}`));
        }
    }
    
    /**
     * Обработка команды /backup
     */
    handleBackup() {
        const backups = this.fileManager.listBackups(10);
        
        if (backups.length === 0) {
            console.log(chalk.gray('Бэкапы не найдены'));
            return;
        }
        
        console.log(chalk.cyan('\n📦 Последние бэкапы:'));
        console.log(chalk.gray('─'.repeat(60)));
        
        backups.forEach((b, i) => {
            const date = new Date(b.mtime).toLocaleString('ru-RU');
            const size = (b.size / 1024).toFixed(2);
            console.log(chalk.gray(`${i + 1}. ${b.path}`));
            console.log(chalk.gray(`   Размер: ${size} KB | Дата: ${date}`));
        });
        
        console.log(chalk.gray('─'.repeat(60)) + '\n');
    }
    
    /**
     * Показать справку
     */
    showHelp() {
        console.log(chalk.cyan('\n📚 СПРАВКА ПО КОМАНДАМ:'));
        console.log(chalk.gray('─'.repeat(50)));
        console.log(chalk.white('  /help              ') + chalk.gray('- показать эту справку'));
        console.log(chalk.white('  /create <описание> ') + chalk.gray('- создать файлы по описанию'));
        console.log(chalk.white('  /edit <файл> <изм> ') + chalk.gray('- редактировать файл'));
        console.log(chalk.white('  /ask <вопрос>      ') + chalk.gray('- задать вопрос AI'));
        console.log(chalk.white('  /ls [папка]        ') + chalk.gray('- показать файлы в папке'));
        console.log(chalk.white('  /cd <папка>        ') + chalk.gray('- сменить директорию'));
        console.log(chalk.white('  /backup            ') + chalk.gray('- показать последние бэкапы'));
        console.log(chalk.white('  /clear             ') + chalk.gray('- очистить экран'));
        console.log(chalk.white('  /exit              ') + chalk.gray('- выйти из агента'));
        console.log(chalk.gray('─'.repeat(50)) + '\n');
        
        console.log(chalk.cyan('📝 ПРИМЕРЫ:'));
        console.log(chalk.gray('  /create создай HTML страницу с калькулятором'));
        console.log(chalk.gray('  /edit main.js добавь обработку ошибок'));
        console.log(chalk.gray('  /ask как работать с массивами в JavaScript?\n'));
    }
    
    /**
     * Обработка команды пользователя
     */
    async handleCommand(input) {
        const trimmed = input.trim();
        if (!trimmed) return;
        
        const parts = trimmed.split(/\s+/);
        const command = parts[0].toLowerCase();
        const args = parts.slice(1);
        
        switch (command) {
            case '/help':
            case '/h':
            case '?':
                this.showHelp();
                break;
                
            case '/create':
            case '/c':
                await this.handleCreate(args.join(' '));
                break;
                
            case '/edit':
            case '/e':
                await this.handleEdit(args);
                break;
                
            case '/ask':
            case '/a':
                await this.handleAsk(args.join(' '));
                break;
                
            case '/ls':
            case '/l':
                this.handleList(args[0] || this.currentDir);
                break;
                
            case '/cd':
                this.handleCd(args[0]);
                break;
                
            case '/backup':
            case '/b':
                this.handleBackup();
                break;
                
            case '/clear':
                console.clear();
                this.showBanner();
                break;
                
            case '/exit':
            case '/quit':
            case '/q':
            case 'exit':
                this.isRunning = false;
                console.log(chalk.green('\n👋 До свидания!\n'));
                break;
                
            default:
                // Если команда не распознана, пробуем как вопрос к AI
                console.log(chalk.yellow('⚠️  Неизвестная команда. Возможно вы хотели задать вопрос?'));
                console.log(chalk.gray('Используйте /ask для вопросов или /help для справки\n'));
        }
    }
    
    /**
     * Главный цикл CLI
     */
    async run() {
        this.showBanner();
        await this.launchBridge();
        this.showHelp();
        
        console.log(chalk.green('Агент готов к работе!\n'));
        
        // Основной цикл
        while (this.isRunning) {
            try {
                const prefix = this.currentDir ? `[${this.currentDir}]` : '';
                const prompt = chalk.cyan(`${prefix}puter> `);
                
                const input = readlineSync.question(prompt, {
                    limit: /^.+/,
                    limitMessage: ''
                });
                
                await this.handleCommand(input);
            } catch (err) {
                // Пользователь прервал ввод (Ctrl+C)
                if (err.message === 'User interrupted') {
                    console.log(chalk.yellow('\n⚠️  Используйте /exit для выхода'));
                    continue;
                }
                this.logger.error(`Ошибка ввода: ${err.message}`);
            }
        }
        
        process.exit(0);
    }
}

// Запуск агента
const agent = new PuterAgent();
agent.run().catch(err => {
    logger.error(`Критическая ошибка: ${err.message}`);
    console.log(chalk.red('\n❌ Критическая ошибка:', err.message));
    process.exit(1);
});
