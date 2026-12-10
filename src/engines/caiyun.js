ENGINES['彩云小译'] = defineEngine({
    maxChars: 3000, batchSize: 20, batchChars: 3000,
    TOKEN: 'token:qgemv4jr1y38jyq6vhvi',
    session: null,
    pending: null,
    auth(force) {
        if (this.session && !force) return Promise.resolve(this.session);
        if (!this.pending) {
            this.pending = (async () => {
                const browser_id = randomHex(32);
                const res = await request({
                    method: 'POST',
                    url: 'https://api.interpreter.caiyunai.com/v1/user/jwt/generate',
                    timeout: 30000,
                    headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'Origin': 'https://fanyi.caiyunapp.com' },
                    data: JSON.stringify({ browser_id }),
                });
                const jwt = parseJSON(res.responseText, '彩云小译').jwt;
                if (!jwt) throw new TranslateError('彩云小译鉴权失败');
                this.session = { browser_id, jwt };
                return this.session;
            })().finally(() => { this.pending = null; });
        }
        return this.pending;
    },
    async translateBatch(texts) {
        const lines = [], spans = [];
        for (const t of texts) {
            const ls = t.split('\n');
            spans.push([lines.length, ls.length]);
            lines.push(...ls);
        }
        for (let attempt = 0; attempt < 2; attempt++) {
            const s = await this.auth(attempt > 0); // jwt 失效时重新鉴权一次
            let res;
            try {
                res = await request({
                    method: 'POST',
                    url: 'https://api.interpreter.caiyunai.com/v1/translator',
                    timeout: 30000, // 彩云首个请求常需 10 秒以上
                    headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'T-Authorization': s.jwt },
                    data: JSON.stringify({ source: lines, trans_type: 'auto2zh', detect: true, browser_id: s.browser_id }),
                });
            } catch (err) {
                // jwt 过期时服务端返回 401/403: 丢弃缓存的 jwt, 重新鉴权再试一次
                if ([401, 403].includes(err.status)) {
                    if (this.session === s) this.session = null;
                    if (attempt === 0) continue;
                }
                throw err;
            }
            const data = parseJSON(res.responseText, '彩云小译');
            if (Array.isArray(data.target) && data.target.length === lines.length) {
                const out = data.target.map(caiyunDecode);
                return spans.map(([start, n]) => out.slice(start, start + n).join('\n'));
            }
        }
        throw new TranslateError('彩云小译返回异常');
    },
});

