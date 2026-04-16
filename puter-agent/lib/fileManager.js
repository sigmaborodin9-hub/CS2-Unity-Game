/**
 * Менеджер файлов для Puter Agent
 * Создание, редактирование и удаление файлов с защитой
 */

const fs = require('fs');
const path = require('path');

class FileManager {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
        this.workspace = path.resolve(config.workspace || './workspace');
        this.backupEnabled = config.backupBeforeWrite !== false;
        this.autoCreateFolders = config.autoCreateFolders !== false;
        
        // Создаем рабочую директорию если не существует
        if (!fs.existsSync(this.workspace)) {
            fs.mkdirSync(this.workspace, { recursive: true });
            this.logger.info(`Создана рабочая директория: ${this.workspace}`);
        }
    }
    
    /**
     * Валидация пути к файлу
     * @param {string} filename - Имя файла
     * @returns {string|null} - Нормализованный путь или null если опасный
     */
    validatePath(filename) {
        if (!filename || typeof filename !== 'string') {
            return null;
        }
        
        // Удаляем лишние пробелы
        filename = filename.trim();
        
        // Проверяем на опасные паттерны
        const dangerousPatterns = [
            /\.\./,              // Обход директорий
            /^\//,               // Абсолютный путь Unix
            /^[A-Z]:/i,          // Абсолютный путь Windows
            /[<>:"|?*\0]/,       // Недопустимые символы
            /[\x00-\x1f\x7f]/    // Контрольные символы
        ];
        
        for (const pattern of dangerousPatterns) {
            if (pattern.test(filename)) {
                this.logger.warn(`Опасный путь обнаружен: ${filename}`);
                return null;
            }
        }
        
        // Нормализуем путь
        const normalized = path.normalize(filename);
        
        // Проверяем что путь остается внутри workspace
        const fullPath = path.join(this.workspace, normalized);
        const resolvedWorkspace = path.resolve(this.workspace);
        const resolvedFull = path.resolve(fullPath);
        
        if (!resolvedFull.startsWith(resolvedWorkspace)) {
            this.logger.warn(`Путь выходит за пределы workspace: ${filename}`);
            return null;
        }
        
        return normalized;
    }
    
    /**
     * Создание директории если не существует
     */
    ensureDirectory(filePath) {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
            if (this.autoCreateFolders) {
                fs.mkdirSync(dir, { recursive: true });
                this.logger.debug(`Создана директория: ${dir}`);
                return true;
            } else {
                this.logger.error(`Директория не существует: ${dir}`);
                return false;
            }
        }
        return true;
    }
    
    /**
     * Создание бэкапа файла
     */
    createBackup(filePath) {
        if (!this.backupEnabled || !fs.existsSync(filePath)) {
            return false;
        }
        
        try {
            const backupPath = `${filePath}.${Date.now()}.bak`;
            fs.copyFileSync(filePath, backupPath);
            this.logger.debug(`Создан бэкап: ${backupPath}`);
            
            // Храним только последние 5 бэкапов для каждого файла
            const dir = path.dirname(filePath);
            const baseName = path.basename(filePath);
            const backupFiles = fs.readdirSync(dir)
                .filter(f => f.startsWith(baseName + '.') && f.endsWith('.bak'))
                .sort()
                .reverse();
            
            backupFiles.slice(5).forEach(f => {
                fs.unlinkSync(path.join(dir, f));
            });
            
            return true;
        } catch (err) {
            this.logger.error(`Ошибка создания бэкапа: ${err.message}`);
            return false;
        }
    }
    
    /**
     * Создание файла
     * @param {string} filename - Имя файла
     * @param {string} content - Содержимое
     * @returns {boolean} - Успех операции
     */
    createFile(filename, content) {
        const validPath = this.validatePath(filename);
        if (!validPath) {
            this.logger.error(`Невалидный путь файла: ${filename}`);
            return false;
        }
        
        const fullPath = path.join(this.workspace, validPath);
        
        try {
            // Создаем директорию если нужно
            if (!this.ensureDirectory(fullPath)) {
                return false;
            }
            
            // Создаем бэкап если файл уже существует
            if (fs.existsSync(fullPath)) {
                this.createBackup(fullPath);
            }
            
            // Записываем файл с UTF-8 кодировкой
            fs.writeFileSync(fullPath, content, 'utf8');
            this.logger.info(`Файл создан: ${validPath}`);
            return true;
        } catch (err) {
            this.logger.error(`Ошибка создания файла ${filename}: ${err.message}`);
            return false;
        }
    }
    
    /**
     * Создание нескольких файлов
     * @param {Array<{name: string, content: string}>} files
     * @returns {Object} - Статистика операций
     */
    createFiles(files) {
        const stats = {
            total: files.length,
            success: 0,
            failed: 0,
            errors: []
        };
        
        for (const file of files) {
            if (this.createFile(file.name, file.content)) {
                stats.success++;
            } else {
                stats.failed++;
                stats.errors.push({
                    name: file.name,
                    error: 'Failed to create'
                });
            }
        }
        
        return stats;
    }
    
    /**
     * Редактирование файла (добавление/замена содержимого)
     * @param {string} filename - Имя файла
     * @param {string} changes - Изменения
     * @param {string} mode - Режим: 'append', 'replace', 'prepend'
     * @returns {boolean}
     */
    editFile(filename, changes, mode = 'replace') {
        const validPath = this.validatePath(filename);
        if (!validPath) {
            this.logger.error(`Невалидный путь файла: ${filename}`);
            return false;
        }
        
        const fullPath = path.join(this.workspace, validPath);
        
        try {
            // Проверяем существование файла
            if (!fs.existsSync(fullPath)) {
                this.logger.warn(`Файл не существует, создаем новый: ${filename}`);
                return this.createFile(filename, changes);
            }
            
            // Создаем бэкап
            this.createBackup(fullPath);
            
            // Читаем текущее содержимое
            let currentContent = fs.readFileSync(fullPath, 'utf8');
            
            // Применяем изменения в зависимости от режима
            let newContent;
            switch (mode) {
                case 'append':
                    newContent = currentContent + '\n' + changes;
                    break;
                case 'prepend':
                    newContent = changes + '\n' + currentContent;
                    break;
                case 'replace':
                default:
                    newContent = changes;
            }
            
            // Записываем обновленное содержимое
            fs.writeFileSync(fullPath, newContent, 'utf8');
            this.logger.info(`Файл отредактирован: ${validPath} (режим: ${mode})`);
            return true;
        } catch (err) {
            this.logger.error(`Ошибка редактирования файла ${filename}: ${err.message}`);
            return false;
        }
    }
    
    /**
     * Удаление файла
     * @param {string} filename - Имя файла
     * @returns {boolean}
     */
    deleteFile(filename) {
        const validPath = this.validatePath(filename);
        if (!validPath) {
            this.logger.error(`Невалидный путь файла: ${filename}`);
            return false;
        }
        
        const fullPath = path.join(this.workspace, validPath);
        
        try {
            if (!fs.existsSync(fullPath)) {
                this.logger.warn(`Файл не существует: ${filename}`);
                return false;
            }
            
            // Создаем бэкап перед удалением
            this.createBackup(fullPath);
            
            fs.unlinkSync(fullPath);
            this.logger.info(`Файл удален: ${validPath}`);
            return true;
        } catch (err) {
            this.logger.error(`Ошибка удаления файла ${filename}: ${err.message}`);
            return false;
        }
    }
    
    /**
     * Получение списка файлов в директории
     * @param {string} dirPath - Путь директории
     * @returns {Array}
     */
    listFiles(dirPath = '') {
        const validPath = this.validatePath(dirPath || '.');
        if (!validPath) {
            return [];
        }
        
        const fullPath = path.join(this.workspace, validPath);
        
        try {
            if (!fs.existsSync(fullPath)) {
                return [];
            }
            
            const items = fs.readdirSync(fullPath, { withFileTypes: true });
            return items.map(item => ({
                name: item.name,
                isDirectory: item.isDirectory(),
                path: path.join(validPath, item.name)
            }));
        } catch (err) {
            this.logger.error(`Ошибка чтения директории: ${err.message}`);
            return [];
        }
    }
    
    /**
     * Проверка существования директории
     */
    directoryExists(dirPath) {
        const validPath = this.validatePath(dirPath);
        if (!validPath) {
            return false;
        }
        
        const fullPath = path.join(this.workspace, validPath);
        return fs.existsSync(fullPath) && fs.statSync(fullPath).isDirectory();
    }
    
    /**
     * Получение содержимого файла
     */
    readFile(filename) {
        const validPath = this.validatePath(filename);
        if (!validPath) {
            return null;
        }
        
        const fullPath = path.join(this.workspace, validPath);
        
        try {
            if (!fs.existsSync(fullPath)) {
                return null;
            }
            
            return fs.readFileSync(fullPath, 'utf8');
        } catch (err) {
            this.logger.error(`Ошибка чтения файла ${filename}: ${err.message}`);
            return null;
        }
    }
    
    /**
     * Список последних бэкапов
     */
    listBackups(limit = 10) {
        try {
            const backupDir = path.join(this.workspace);
            if (!fs.existsSync(backupDir)) {
                return [];
            }
            
            const allFiles = fs.readdirSync(backupDir, { recursive: true })
                .filter(f => f.endsWith('.bak'));
            
            const backups = allFiles.map(f => {
                const fullPath = path.join(backupDir, f);
                const stats = fs.statSync(fullPath);
                return {
                    path: f,
                    size: stats.size,
                    mtime: stats.mtime
                };
            });
            
            // Сортируем по времени (новые первые)
            backups.sort((a, b) => b.mtime - a.mtime);
            
            return backups.slice(0, limit);
        } catch (err) {
            this.logger.error(`Ошибка получения списка бэкапов: ${err.message}`);
            return [];
        }
    }
    
    /**
     * Получение полного пути workspace
     */
    getWorkspace() {
        return this.workspace;
    }
}

module.exports = FileManager;
