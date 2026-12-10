ENGINES['有道翻译mobile'] = defineEngine({
    maxChars: 2000,
    async translate(text) {
        const res = await request({
            method: 'POST',
            url: 'https://m.youdao.com/translate',
            data: formBody({ inputtext: text, type: 'AUTO' }),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            anonymous: true,
        });
        const block = /id="translateResult">([\s\S]*?)<\/ul>/.exec(res.responseText || '');
        const items = block ? [...block[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => htmlToText(m[1])) : [];
        if (!items.length) throw new TranslateError('有道翻译返回异常');
        return items.join('\n');
    },
});

