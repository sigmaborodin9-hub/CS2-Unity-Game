/**
 * Механизм повторов с экспоненциальной задержкой
 * Обработка таймаутов и временных ошибок сети
 */

class RetryHandler {
    constructor(options = {}) {
        this.maxRetries = options.maxRetries || 3;
        this.baseDelay = options.baseDelay || 1000; // 1 секунда
        this.maxDelay = options.maxDelay || 30000;  // 30 секунд
        this.timeout = options.timeout || 120000;    // 2 минуты
    }
    
    /**
     * Вычисление задержки с экспоненциальным ростом и джиттером
     * @param {number} attempt - Номер попытки (0-based)
     * @returns {number} - Задержка в миллисекундах
     */
    calculateDelay(attempt) {
        // Экспоненциальная задержка: baseDelay * 2^attempt
        const exponentialDelay = this.baseDelay * Math.pow(2, attempt);
        
        // Добавляем джиттер (±20%) для предотвращения thundering herd
        const jitter = (Math.random() - 0.5) * 0.4 * exponentialDelay;
        
        // Ограничиваем максимальную задержку
        return Math.min(exponentialDelay + jitter, this.maxDelay);
    }
    
    /**
     * Проверка является ли ошибка временной (можно повторить)
     * @param {Error} error
     * @returns {boolean}
     */
    isRetryableError(error) {
        if (!error) return false;
        
        const retryableMessages = [
            'timeout',
            'ETIMEDOUT',
            'ECONNRESET',
            'ENOTFOUND',
            'network',
            'temporarily unavailable',
            'rate limit',
            'too many requests'
        ];
        
        const errorMessage = (error.message || '').toLowerCase();
        
        // Проверяем код ошибки
        if (error.code && ['ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND'].includes(error.code)) {
            return true;
        }
        
        // Проверяем сообщение об ошибке
        return retryableMessages.some(msg => errorMessage.includes(msg));
    }
    
    /**
     * Создание промиса с таймаутом
     * @param {Promise} promise
     * @param {number} timeout - Таймаут в мс
     * @returns {Promise}
     */
    withTimeout(promise, timeout = this.timeout) {
        return Promise.race([
            promise,
            new Promise((_, reject) => 
                setTimeout(() => reject(new Error(`Timeout after ${timeout}ms`)), timeout)
            )
        ]);
    }
    
    /**
     * Выполнение функции с повторами
     * @param {Function} fn - Асинхронная функция для выполнения
     * @param {Object} options - Дополнительные опции
     * @returns {Promise}
     */
    async execute(fn, options = {}) {
        const maxRetries = options.maxRetries ?? this.maxRetries;
        const timeout = options.timeout ?? this.timeout;
        let lastError;
        
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                // Выполняем функцию с таймаутом
                const result = await this.withTimeout(fn(), timeout);
                
                if (attempt > 0) {
                    console.log(`✅ Успешно после ${attempt} повтор${attempt === 1 ? 'а' : 'ов'}`);
                }
                
                return result;
            } catch (error) {
                lastError = error;
                
                // Логируем ошибку
                const errorMsg = error.message || String(error);
                console.log(`⚠️  Попытка ${attempt + 1}/${maxRetries + 1} failed: ${errorMsg}`);
                
                // Если это последняя попытка или ошибка не временная - выбрасываем
                if (attempt >= maxRetries || !this.isRetryableError(error)) {
                    break;
                }
                
                // Вычисляем задержку перед следующей попыткой
                const delay = this.calculateDelay(attempt);
                console.log(`⏳ Следующая попытка через ${Math.round(delay / 1000)}с...`);
                
                // Ждем перед следующей попыткой
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }
        
        // Все попытки исчерпаны
        throw new Error(
            `Все ${maxRetries + 1} попыток исчерпаны. Последняя ошибка: ${lastError?.message || lastError}`
        );
    }
    
    /**
     * Простая задержка
     * @param {number} ms - Миллисекунды
     * @returns {Promise}
     */
    static async sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = RetryHandler;
