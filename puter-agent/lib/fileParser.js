/**
 * Парсер файлов из ответа AI
 * Распознает маркеры файлов и извлекает имя файла и содержимое
 */

class FileParser {
    constructor() {
        // Паттерны для распознавания файлов
        // Примечание: паттерны определены как комментарии, реальная логика в parseFiles()
    }
    
    /**
     * Очистка имени файла от опасных символов
     */
    sanitizeFilename(filename) {
        if (!filename) return null;
        
        // Удаляем лишние пробелы
        filename = filename.trim();
        
        // Удаляем кавычки если есть
        filename = filename.replace(/^["']|["']$/g, '');
        
        // Проверяем на опасные символы
        const dangerousPatterns = [
            /\.\./g,           // Обход директорий
            /[<>:"|?*]/g,      // Недопустимые символы Windows
            /^\//,             // Абсолютный путь Unix
            /^[A-Z]:/i,        // Абсолютный путь Windows
            /[\0-\x1f\x7f]/g   // Контрольные символы
        ];
        
        for (const pattern of dangerousPatterns) {
            if (pattern.test(filename)) {
                return null;
            }
        }
        
        return filename;
    }
    
    /**
     * Извлечение файлов из текста ответа AI
     * @param {string} text - Текст ответа от AI
     * @returns {Array<{name: string, content: string}>}
     */
    parseFiles(text) {
        if (!text || typeof text !== 'string') {
            return [];
        }
        
        const files = [];
        const seen = new Set();
        
        // Паттерн 1: === FILE: путь ===
        const pattern1 = /===\s*FILE:\s*([^\n=]+?)\s*===([\s\S]*?)(?=^===\s*FILE:|\n===|$)/gim;
        let match;
        while ((match = pattern1.exec(text)) !== null) {
            const name = this.sanitizeFilename(match[1]);
            if (name && !seen.has(name)) {
                seen.add(name);
                let content = match[2].trim();
                // Удаляем возможные закрывающие маркеры из контента
                content = content.replace(/\n===.*$/m, '').trim();
                files.push({ name, content });
            }
        }
        
        // Паттерн 2: ```путь\nсодержимое```
        const pattern2 = /^```\s*([^\n`]+?)\n([\s\S]*?)```/gim;
        while ((match = pattern2.exec(text)) !== null) {
            const name = this.sanitizeFilename(match[1]);
            if (name && !seen.has(name)) {
                seen.add(name);
                files.push({ name, content: match[2].trim() });
            }
        }
        
        // Паттерн 3: // FILE: путь
        const pattern3 = /^\/\/\s*FILE:\s*([^\n]+?)\n([\s\S]*?)(?=^\/\/\s*FILE:|^\/\/\/\s*END|$)/gim;
        while ((match = pattern3.exec(text)) !== null) {
            const name = this.sanitizeFilename(match[1]);
            if (name && !seen.has(name)) {
                seen.add(name);
                let content = match[2].trim();
                content = content.replace(/^\/\/\/\s*END.*$/m, '').trim();
                files.push({ name, content });
            }
        }
        
        // Паттерн 4: <!-- FILE: путь -->
        const pattern4 = /<!--\s*FILE:\s*([^\n>]+?)\s*-->\n([\s\S]*?)(?=^<!--\s*FILE:|$)/gim;
        while ((match = pattern4.exec(text)) !== null) {
            const name = this.sanitizeFilename(match[1]);
            if (name && !seen.has(name)) {
                seen.add(name);
                files.push({ name, content: match[2].trim() });
            }
        }
        
        // Паттерн 5: # FILE: путь
        const pattern5 = /^#\s*FILE:\s*([^\n]+?)\n([\s\S]*?)(?=^#\s*FILE:|^#\s*END|$)/gim;
        while ((match = pattern5.exec(text)) !== null) {
            const name = this.sanitizeFilename(match[1]);
            if (name && !seen.has(name)) {
                seen.add(name);
                let content = match[2].trim();
                content = content.replace(/^#\s*END.*$/m, '').trim();
                files.push({ name, content });
            }
        }
        
        return files;
    }
    
    /**
     * Проверка содержит ли текст файлы для создания
     */
    hasFiles(text) {
        const files = this.parseFiles(text);
        return files.length > 0;
    }
    
    /**
     * Получение списка имен файлов из ответа
     */
    getFileNames(text) {
        const files = this.parseFiles(text);
        return files.map(f => f.name);
    }
}

module.exports = FileParser;
