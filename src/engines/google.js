ENGINES['谷歌翻译'] = defineEngine({
    maxChars: 800, batchSize: 16, batchChars: 800, // GET 请求, 控制 URL 长度
    prefer: 0,
    endpoints: [
        'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN',
        'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN',
    ],
    async translateBatch(texts) {
        let lastErr;
        for (let i = 0; i < this.endpoints.length; i++) {
            const idx = (this.prefer + i) % this.endpoints.length;
            try {
                const url = this.endpoints[idx] + '&' + texts.map(t => 'q=' + enc(t)).join('&');
                const res = await request({ method: 'GET', url, anonymous: true, nocache: true });
                const data = parseJSON(res.responseText, '谷歌翻译');
                if (!Array.isArray(data)) throw new TranslateError('谷歌翻译返回格式异常');
                const list = texts.length === 1 && typeof data[0] === 'string' ? [data[0]] : data.map(item => (Array.isArray(item) ? item[0] : item));
                if (list.length !== texts.length || list.some(v => typeof v !== 'string')) throw new TranslateError('谷歌翻译返回格式异常');
                this.prefer = idx; // 记住可用的接口
                return list;
            } catch (err) {
                lastErr = err;
            }
        }
        throw lastErr;
    },
});

