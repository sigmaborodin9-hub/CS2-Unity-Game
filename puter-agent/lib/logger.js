/**
 * Система логирования для Puter Agent
 * Поддерживает уровни: error, warn, info, debug
 * Вывод в консоль с цветами и запись в файл
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

// Цвета для разных уровней логирования
const colors = {
    error: chalk.red,
    warn: chalk.yellow,
    info: chalk.green,
    debug: chalk.blue
};

// Префиксы для уровней
const prefixes = {
    error: '❌ ERROR',
    warn: '⚠️  WARN',
    info: '✅ INFO',
    debug: '🔍 DEBUG'
};

class Logger {
    constructor(config) {
        this.level = config.level || 'info';
        this.logFile = config.file || 'logs/agent.log';
        this.maxFileSize = 10 * 1024 * 1024; // 10MB
        
        // Уровни логирования (число)
        this.levels = {
            error: 0,
            warn: 1,
            info: 2,
            debug: 3
        };
        
        // Создаем директорию для логов если не существует
        const logDir = path.dirname(this.logFile);
        if (!fs.existsSync(logDir)) {
            fs.mkdirSync(logDir, { recursive: true });
        }
        
        // Проверяем размер файла и ротируем если нужно
        this.rotateLogIfNeeded();
    }
    
    /**
     * Проверка необходимости ротации логов
     */
    rotateLogIfNeeded() {
        try {
            if (fs.existsSync(this.logFile)) {
                const stats = fs.statSync(this.logFile);
                if (stats.size > this.maxFileSize) {
                    // Переименовываем старый лог
                    const backupFile = `${this.logFile}.${Date.now()}.bak`;
                    fs.renameSync(this.logFile, backupFile);
                    
                    // Удаляем старые бэкапы (оставляем последние 5)
                    const logDir = path.dirname(this.logFile);
                    const backupFiles = fs.readdirSync(logDir)
                        .filter(f => f.startsWith('agent.log.') && f.endsWith('.bak'))
                        .sort()
                        .reverse();
                    
                    backupFiles.slice(5).forEach(f => {
                        fs.unlinkSync(path.join(logDir, f));
                    });
                }
            }
        } catch (err) {
            console.error(chalk.red('Ошибка при ротации логов:'), err.message);
        }
    }
    
    /**
     * Форматирование даты для лога
     */
    formatDate() {
        const now = new Date();
        return now.toISOString().replace('T', ' ').substring(0, 19);
    }
    
    /**
     * Запись в файл лога
     */
    writeToFile(message, level) {
        try {
            const timestamp = this.formatDate();
            const logEntry = `[${timestamp}] [${level.toUpperCase()}] ${message}\n`;
            
            fs.appendFileSync(this.logFile, logEntry, 'utf8');
            
            // Проверяем ротацию после записи
            this.rotateLogIfNeeded();
        } catch (err) {
            console.error(chalk.red('Ошибка записи в лог-файл:'), err.message);
        }
    }
    
    /**
     * Основной метод логирования
     */
    log(level, message, ...args) {
        // Проверяем уровень логирования
        if (this.levels[level] > this.levels[this.level]) {
            return;
        }
        
        // Форматируем сообщение
        const formattedMessage = typeof message === 'object' 
            ? JSON.stringify(message, null, 2)
            : String(message);
        
        const fullMessage = args.length > 0 
            ? formattedMessage + ' ' + args.map(a => 
                typeof a === 'object' ? JSON.stringify(a) : String(a)
              ).join(' ')
            : formattedMessage;
        
        // Вывод в консоль с цветом
        const colorFn = colors[level] || chalk.white;
        const prefix = prefixes[level] || level.toUpperCase();
        console.log(colorFn(`[${prefix}] ${fullMessage}`));
        
        // Запись в файл
        this.writeToFile(fullMessage, level);
    }
    
    error(message, ...args) {
        this.log('error', message, ...args);
    }
    
    warn(message, ...args) {
        this.log('warn', message, ...args);
    }
    
    info(message, ...args) {
        this.log('info', message, ...args);
    }
    
    debug(message, ...args) {
        this.log('debug', message, ...args);
    }
}

module.exports = Logger;
