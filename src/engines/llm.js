// 用户自己配置的大模型(OpenAI 兼容接口): 批量时让模型按 JSON 数组返回, 格式不对就逐条翻译
ENGINES[AI_ENGINE] = defineEngine({
    keyId: 'ai', // 需要用户配置: 不作为其他引擎失败时的备用, 免得悄悄消耗付费额度
    // 小批量、高并发: 模型要写完整批才返回, 批越大首段出现越晚; 拆小后各批并行, 先完成的先显示
    maxChars: 2000, batchSize: 4, batchChars: 1200, concurrency: 6, // 并发遇到限流会自动减半, 见 Translator.throttle
    ready() { const c = aiCfg(); return !!(c.base && c.model); },
    cacheTag() { return aiCfg().model; }, // 换模型后不沿用旧模型的缓存译文
    async translateBatch(texts) {
        const cfg = aiCfg();
        if (!cfg.base || !cfg.model) throw new TranslateError('LLM 翻译未配置：请在控制面板「全局设置 → LLM 翻译」填写接口地址并选择模型', { fatal: true });
        const one = t => aiCall(cfg, [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: t }], { chars: t.length }).then(r => r.text);
        if (texts.length === 1) return [await one(texts[0])];
        const input = JSON.stringify(texts);
        const batch = await aiCall(cfg, [{ role: 'system', content: AI_BATCH_PROMPT }, { role: 'user', content: input }], { chars: input.length, items: texts.length });
        const list = parseAiList(batch.text, texts.length);
        if (list) return list;
        console.warn('[Glossa] LLM 没有按格式返回批量结果，改为逐条翻译');
        // 逐条翻译(每批最多 2 条同时): 单条因内容被拒(400 等)只让这一条报错; 限流、配置、网络与 5xx 错误抛给上层退避/重试(整批重发)
        const out = new Array(texts.length).fill('');
        const isHard = err => !err || err.fatal || !err.status || err.status === 429 || err.status >= 500 || [401, 403, 404, 456].includes(err.status);
        let next = 0, hard = null, firstErr = null, ok = 0;
        const worker = async () => {
            while (next < texts.length && !hard) {
                const i = next++;
                try { out[i] = await one(texts[i]); ok++; } catch (err) { firstErr = firstErr || err; if (isHard(err)) hard = err; }
            }
        };
        await Promise.all([worker(), worker()]);
        if (hard) throw hard;
        if (!ok && firstErr) throw firstErr; // 全部失败: 按整批失败处理
        return out;
    },
});

