// 用户自己配置的大模型(OpenAI 兼容接口): 批量时让模型按 JSON 数组返回, 格式不对就逐条翻译
ENGINES[AI_ENGINE] = defineEngine({
    keyId: 'ai', // 需要用户配置: 不作为其他引擎失败时的备用, 免得悄悄消耗付费额度
    // 小批量、高并发: 模型要写完整批才返回, 批越大首段出现越晚; 拆小后各批并行, 先完成的先显示
    maxChars: 2000, batchSize: 4, batchChars: 1200, concurrency: 6, // 并发遇到限流会自动减半, 见 Translator.throttle
    ready() { const c = aiCfg(); return !!(c.base && c.model); },
    cacheTag() { return aiCfg().model; }, // 换模型后不沿用旧模型的缓存译文
    // 旧版本可能把拒绝翻译的回复存成了译文; 只按明显的拒绝剔除, 免得误判的正常译文每次都重新付费请求
    badCache: (text, value) => !String(value || '').trim() || aiRefused(text, value, true),
    async translateBatch(texts) {
        const cfg = aiCfg();
        if (!cfg.base || !cfg.model) throw new TranslateError('LLM 翻译未配置：请在控制面板「全局设置 → LLM 翻译」填写接口地址并选择模型', { fatal: true });
        const caps = () => aiCaps(cfg.model);
        const plain = t => aiCall(cfg, [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: t }], { chars: t.length }).then(r => r.text);
        // 按 JSON 数组发送: 模型更容易把原文当成待处理的数据, 答非所问时也解析不出数组, 能直接识别
        // 格式不对且回复不是拒绝翻译时计数, 连续 AI_JSON_FAILS 次后这个模型改为逐条直接发原文
        const asJson = async list => {
            const input = JSON.stringify(list);
            const r = await aiCall(cfg, [{ role: 'system', content: AI_BATCH_PROMPT }, { role: 'user', content: input }], { chars: input.length, items: list.length });
            const out = parseAiList(r.text, list.length);
            if (out) { if (caps().jsonFails) setAiCaps(cfg.model, { jsonFails: 0 }); return { out }; }
            if (aiNotTranslation(input, r.text)) return { refused: true };
            const n = (caps().jsonFails || 0) + 1;
            setAiCaps(cfg.model, { jsonFails: n, ...(n >= AI_JSON_FAILS ? { noJson: true } : {}) });
            if (n === AI_JSON_FAILS) console.warn(`[Glossa] 「${cfg.model}」多次没有按 JSON 格式返回，以后改为逐条直接发送原文`);
            return {};
        };
        // 单条: 先按 JSON 发, 拒绝翻译时再试一次, 格式不对时改为直接发原文; 仍不是译文时按「失败时自动切换引擎」改用免 Key 引擎翻这一条
        const one = async t => {
            let json = !caps().noJson;
            for (let attempt = 0; attempt < 2; attempt++) {
                if (json) {
                    const r = await asJson([t]);
                    if (r.out && !aiNotTranslation(t, r.out[0])) return { text: r.out[0] };
                    if (!r.out && !r.refused) json = false;
                } else {
                    const text = await plain(t);
                    if (!aiNotTranslation(t, text)) return { text };
                }
            }
            const fb = CFG.auto_switch ? Translator.fallbackOrder().find(n => !Translator.recentlyFailed(n)) : null;
            console.warn(`[Glossa] LLM 没有返回译文（拒绝翻译或答非所问）${fb ? `，这一条改用「${fb}」` : ''}`);
            if (fb) { try { return { text: (await translateWith(ENGINES[fb], [t]))[0], via: fb }; } catch (e) { /* 备用引擎也失败: 按失败显示 */ } }
            return { text: '' };
        };
        const out = new Array(texts.length).fill(''), via = new Array(texts.length).fill(null);
        const done = () => { if (via.some(Boolean)) out.via = via; return out; };
        if (texts.length === 1) { const r = await one(texts[0]); out[0] = r.text; via[0] = r.via || null; return done(); }
        let todo = texts.map((t, i) => i);
        if (!caps().noJson) {
            const r = await asJson(texts);
            if (r.out) todo = todo.filter(i => { if (aiNotTranslation(texts[i], r.out[i])) return true; out[i] = r.out[i]; return false; });
            else console.warn('[Glossa] LLM 没有按格式返回批量结果，改为逐条翻译');
            if (!todo.length) return out;
        }
        // 逐条翻译(格式可靠的模型每批最多 2 条同时, 不按 JSON 发送的模型全部同时): 单条因内容被拒(400 等)只让这一条报错; 限流、配置、网络与 5xx 错误抛给上层退避/重试(整批重发)
        const isHard = err => !err || err.fatal || !err.status || err.status === 429 || err.status >= 500 || [401, 403, 404, 456].includes(err.status);
        let next = 0, hard = null, firstErr = null, ok = texts.length - todo.length;
        const worker = async () => {
            while (next < todo.length && !hard) {
                const i = todo[next++];
                try { const r = await one(texts[i]); out[i] = r.text; via[i] = r.via || null; ok++; } catch (err) { firstErr = firstErr || err; if (isHard(err)) hard = err; }
            }
        };
        await Promise.all(Array.from({ length: caps().noJson ? todo.length : Math.min(2, todo.length) }, worker));
        if (hard) throw hard;
        if (!ok && firstErr) throw firstErr; // 全部失败: 按整批失败处理
        return done();
    },
});

