/* ============================ 网络请求 ============================ */

class TranslateError extends Error {
    constructor(message, { fatal = false, status = 0 } = {}) {
        super(message);
        this.fatal = fatal;
        this.status = status;
    }
}

const HTTP_HINT = { 400: '请求无效', 401: '认证失败', 403: '访问被拒绝', 404: '地址不存在', 429: '请求过于频繁', 456: '额度已用完' };

function request(details) {
    return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
            timeout: 15000,
            ...details,
            onload: res => {
                if (res.status >= 200 && res.status < 300) return resolve(res);
                const hint = HTTP_HINT[res.status] ? `（${HTTP_HINT[res.status]}）` : '';
                const err = new TranslateError(`HTTP ${res.status}${hint}`, { status: res.status }); // 是否致命由引擎决定(见 markFatalForKeyed)
                try { err.body = typeof res.responseText === 'string' ? res.responseText.slice(0, 4000) : ''; } catch (e) { /* 忽略 */ }
                try { const m = /^retry-after:\s*(\d+)/im.exec(res.responseHeaders || ''); if (m) err.retryAfter = Number(m[1]); } catch (e) { /* 忽略 */ }
                reject(err);
            },
            onerror: () => reject(new TranslateError('网络错误')),
            ontimeout: () => reject(new TranslateError('请求超时')),
            onabort: () => reject(new TranslateError('请求被中止')),
        });
    });
}

function parseJSON(text, label) {
    try { return JSON.parse(text); } catch (e) { throw new TranslateError(`${label}返回内容无法解析`); }
}

// shouldContinue: 返回 false 时立即放弃剩余重试(例如其他批次已切换引擎)
async function withRetry(task, times = 3, baseDelay = 600, shouldContinue = null) {
    let lastErr;
    for (let i = 0; i < times; i++) {
        try {
            return await task();
        } catch (err) {
            lastErr = err;
            if (err && (err.fatal || err.rateLimited)) break; // 限流由 Translator.run 统一退避, 不在这里快速重试
            if (shouldContinue && !shouldContinue()) break;
            if (i < times - 1) {
                await sleep(baseDelay * 2 ** i + Math.random() * 300);
                if (shouldContinue && !shouldContinue()) break;
            }
        }
    }
    throw lastErr;
}

