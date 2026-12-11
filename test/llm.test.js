const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'dist', 'glossa.user.js'), 'utf8');
const store = {};
let handler = () => ({ status: 500, responseText: '' });
const calls = [];
const ctx = {
    __TEST__: true, console: { log() {}, warn() {}, error: console.error }, setTimeout, clearTimeout, setInterval, clearInterval, TextEncoder, TextDecoder, URL, URLSearchParams,
    GM_getValue: (k, d) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d),
    GM_setValue: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    GM_deleteValue: k => { delete store[k]; },
    GM_xmlhttpRequest(d) {
        const body = d.data ? JSON.parse(d.data) : null;
        calls.push({ method: d.method, url: d.url, headers: d.headers, body });
        let r = handler(d, body);
        // ok(文本) 遇到按 JSON 数组发送的请求时, 自动按同样项数包成 JSON 数组(<think> 留在外面); raw(文本) 原样返回
        if (r && typeof r.auto === 'string' && body && body.messages && /JSON 字符串数组/.test(body.messages[0].content) && !/^\s*[[`]/.test(r.auto.replace(/^<think>[\s\S]*?<\/think>\s*/i, ''))) {
            const u = body.messages[body.messages.length - 1].content;
            let arr = null;
            try { arr = JSON.parse(u.slice(u.indexOf('['))); } catch (e) { /* 不是数组 */ }
            const m = /^(<think>[\s\S]*?<\/think>\s*)?([\s\S]*)$/i.exec(r.auto);
            if (Array.isArray(arr)) r = raw((m[1] || '') + JSON.stringify(arr.map(() => m[2])));
        }
        setTimeout(() => d.onload(r), 0);
    },
    GM_registerMenuCommand() {}, GM_addValueChangeListener() {},
    location: { href: 'https://store.steampowered.com/app/108600/' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { aiBase, aiCfg, parseAiList, aiCall, aiListModels, aiProbe, aiCaps, aiSig, aiSuggest, aiParseOpts, aiFmtOpts, aiLean, aiOptsInfo, AI_TEMPLATES, migrateSettings, SETTINGS_SCHEMA, aiNotTranslation, Cache, cacheName, ENGINES, AI_ENGINE, Translator, markFatalForKeyed, resolveEngineName, DEFAULT_ENGINE, shortEngine, TranslateError, CFG, aiFuzzyFilter, rules, siteLabel, ruleLabel, siteOf, SITES };', ctx);
const x = ctx.__x;
const raw = text => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }) });
const ok = text => ({ ...raw(text), auto: text });
const reset = () => { for (const k of Object.keys(store)) delete store[k]; calls.length = 0; };

// Promise 永远不结束时进程会以退出码 0 静默退出, 这里把没跑完算作失败
let finished = false;
process.on('exit', code => { if (!finished && code === 0) { console.error('FAIL: 测试没有跑完'); process.exitCode = 1; } });

(async () => {
    // aiBase
    assert.strictEqual(x.aiBase('api.openai.com'), 'https://api.openai.com/v1');
    assert.strictEqual(x.aiBase('https://api.deepseek.com/'), 'https://api.deepseek.com/v1');
    assert.strictEqual(x.aiBase('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1');
    assert.strictEqual(x.aiBase('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'), 'https://dashscope.aliyuncs.com/compatible-mode/v1');
    assert.strictEqual(x.aiBase('http://localhost:11434'), 'http://localhost:11434/v1');
    assert.strictEqual(x.aiBase('https://openrouter.ai/api/v1'), 'https://openrouter.ai/api/v1');
    assert.strictEqual(x.aiBase('https://open.bigmodel.cn/api/paas/v4'), 'https://open.bigmodel.cn/api/paas/v4');
    assert.strictEqual(x.aiBase(''), '');
    assert.strictEqual(x.aiBase('   '), '');

    // parseAiList
    assert.deepStrictEqual([...x.parseAiList('```json\n["甲","乙"]\n```', 2)], ['甲', '乙']);
    assert.deepStrictEqual([...x.parseAiList('结果如下：["甲"]', 1)], ['甲']);
    assert.strictEqual(x.parseAiList('["甲"]', 2), null);
    assert.strictEqual(x.parseAiList('["甲", 1]', 2), null);
    assert.strictEqual(x.parseAiList('not json', 1), null);

    // 引擎名/短名/回退
    assert.strictEqual(x.shortEngine(x.AI_ENGINE), 'LLM');
    assert.ok(!x.Translator.fallbackOrder().includes(x.AI_ENGINE), 'AI 引擎不能作为备用');
    assert.ok(x.Translator.fallbackOrder().length >= 3);
    // 不认识的引擎名(更新版本设置的): 本页用默认引擎, 不改写保存值
    reset(); store.translate_choice = '未来的引擎';
    assert.strictEqual(x.resolveEngineName(), x.DEFAULT_ENGINE);
    assert.strictEqual(store.translate_choice, '未来的引擎', '不应改写不认识的引擎名');
    store.translate_choice = x.AI_ENGINE;
    assert.strictEqual(x.resolveEngineName(), x.AI_ENGINE);
    assert.strictEqual(store.translate_choice, x.AI_ENGINE);
    // 模型模糊搜索
    const models = ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1-nano', 'deepseek-chat', 'deepseek-reasoner', 'qwen-plus', 'openai/gpt-5-mini', 'claude-3-5-haiku'];
    const names = q => [...x.aiFuzzyFilter(models, q)].map(r => r.name);
    assert.strictEqual(names('gpt4o')[0], 'gpt-4o', names('gpt4o').join());
    assert.ok(names('gpt4o').includes('gpt-4o-mini'));
    assert.strictEqual(names('reason')[0], 'deepseek-reasoner');
    assert.deepStrictEqual(names('ds chat'), ['deepseek-chat']);
    assert.strictEqual(names('5mini')[0], 'openai/gpt-5-mini');
    assert.deepStrictEqual(names('zzz'), []);
    assert.strictEqual(names('MINI').length, 2);
    const hit = x.aiFuzzyFilter(models, 'dsr')[0];
    assert.strictEqual(hit.name, 'deepseek-reasoner');
    assert.deepStrictEqual([...hit.hits], [0, 4, 9]);
    // 网站/规则显示名
    for (const r of x.rules) { assert.ok(x.siteLabel(r)); assert.ok(x.ruleLabel(r)); }
    assert.strictEqual(x.siteLabel(x.rules.find(r => r.name === 'github')), 'GitHub');
    const ruleNames = new Set(x.rules.map(r => r.name)), siteNames = new Set(x.rules.map(x.siteOf));
    for (const k of Object.keys(x.SITES)) assert.ok(siteNames.has(k), 'SITES 中的网站没有规则: ' + k);
    for (const r of x.rules) assert.ok(x.SITES[x.siteOf(r)] && ruleNames.has(r.name), '网站未在 SITES 中定义: ' + x.siteOf(r));

    // 未配置: 致命错误, ready=false
    reset();
    const ai = x.ENGINES[x.AI_ENGINE];
    assert.strictEqual(ai.ready(), false);
    await assert.rejects(ai.translateBatch(['hi']), e => e.fatal === true);

    // cacheName
    store.ai_base = 'api.example.com'; store.ai_model = 'm1';
    assert.strictEqual(ai.ready(), true);
    assert.strictEqual(x.cacheName(x.AI_ENGINE), 'AI翻译#m1');
    assert.strictEqual(x.cacheName('必应翻译'), '必应翻译');

    // 单条 + Authorization + <think> 去除
    store['apikey:ai'] = 'sk-test';
    handler = () => ok('<think>想一想</think>\n你好');
    assert.deepStrictEqual([...await ai.translateBatch(['Hello'])], ['你好']);
    assert.strictEqual(calls[0].url, 'https://api.example.com/v1/chat/completions');
    assert.strictEqual(calls[0].headers.Authorization, 'Bearer ' + store['apikey:ai']);
    assert.strictEqual(calls[0].body.model, 'm1');
    assert.ok(!('reasoning_effort' in calls[0].body), '默认不发送思考程度');
    assert.ok(!('max_tokens' in calls[0].body), '可能思考的模型不限制输出长度');
    assert.ok(!('tools' in calls[0].body) && !('tool_choice' in calls[0].body));

    // 提供商选项: 原样合并进请求; 接口不接受(400)时不带选项重发并记录, 以后不再发送; 改了选项会重新尝试
    calls.length = 0; store.ai_opts = '{"reasoning_effort": "high", "temperature": 0}';
    handler = (d, b) => (b.reasoning_effort ? { status: 400, responseText: JSON.stringify({ error: { message: 'Unrecognized request argument: reasoning_effort' } }) } : ok('世界'));
    assert.deepStrictEqual([...await ai.translateBatch(['World'])], ['世界']);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0].body.reasoning_effort, 'high');
    assert.strictEqual(calls[0].body.temperature, 0);
    assert.ok(!('reasoning_effort' in calls[1].body) && !('temperature' in calls[1].body));
    assert.deepStrictEqual([...x.aiCaps('m1').rejected], ['reasoning_effort=high, temperature=0']);
    calls.length = 0;
    await ai.translateBatch(['World']);
    assert.strictEqual(calls.length, 1, '被拒绝的选项不再发送');
    assert.ok(!('reasoning_effort' in calls[0].body));
    assert.ok(/不接受/.test(x.aiOptsInfo(x.aiCfg())));
    // 改了选项仍会发送
    calls.length = 0; store.ai_opts = '{"reasoning_effort":"low"}'; handler = () => ok('好');
    await ai.translateBatch(['ok']);
    assert.strictEqual(calls[0].body.reasoning_effort, 'low');

    // 401: 错误信息带接口原因, 标记致命
    handler = () => ({ status: 401, responseText: JSON.stringify({ error: { message: 'Invalid API key' } }) });
    const err = await ai.translateBatch(['x']).then(() => null, e => e);
    assert.ok(err && err.status === 401 && /Invalid API key/.test(err.message), String(err && err.message));
    x.markFatalForKeyed(ai, err);
    assert.ok(err.fatal && /API Key/.test(err.message));
    const e404 = new x.TranslateError('HTTP 404', { status: 404 });
    x.markFatalForKeyed(ai, e404);
    assert.ok(e404.fatal && /接口地址与模型名/.test(e404.message));
    const free = new x.TranslateError('HTTP 403', { status: 403 });
    x.markFatalForKeyed(x.ENGINES['必应翻译'], free);
    assert.ok(!free.fatal, '免 Key 引擎 403 不致命');

    // 批量: 正常 JSON 数组
    delete store.ai_opts; calls.length = 0;
    handler = (d, b) => { const m = b.messages[1].content; const arr = JSON.parse(m.slice(m.indexOf('['))); return ok('```json\n' + JSON.stringify(arr.map(t => '译' + t)) + '\n```'); };
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b', 'c'])], ['译a', '译b', '译c']);
    assert.strictEqual(calls.length, 1);
    // 批量: 格式不对 -> 逐条; 单条按 JSON 也不对时改为直接发原文, 多次后记下这个模型不再按 JSON 发送
    calls.length = 0;
    handler = (d, b) => { const m = b.messages[1].content; return /JSON 字符串数组/.test(b.messages[0].content) ? raw('抱歉我只能翻译一条') : ok('译' + m); };
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b', 'c', 'd', 'e'])], ['译a', '译b', '译c', '译d', '译e']);
    assert.ok(calls.length <= 8, String(calls.length));
    assert.strictEqual(x.aiCaps('m1').noJson, true);

    // 空内容/截断
    handler = () => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }) });
    await assert.rejects(ai.translateBatch(['x']), /截断/);

    // 模型列表: 过滤非对话模型, 去掉 models/ 前缀, 记录 supported_parameters
    reset(); store.ai_base = 'openrouter.ai/api/v1';
    handler = () => ({ status: 200, responseText: JSON.stringify({ data: [
        { id: 'openai/gpt-5-mini', supported_parameters: ['reasoning', 'tools'] },
        { id: 'text-embedding-3-small' },
        { id: 'models/gemini-2.0-flash', supported_parameters: ['tools'] },
        { id: 'whisper-1' },
        { id: 'openai/gpt-5-mini' },
    ] }) });
    const list = await x.aiListModels(x.aiCfg());
    assert.deepStrictEqual([...list], ['gemini-2.0-flash', 'openai/gpt-5-mini']);
    assert.strictEqual(calls[0].method, 'GET');
    assert.strictEqual(calls[0].url, 'https://openrouter.ai/api/v1/models');
    assert.strictEqual(x.aiCaps('openai/gpt-5-mini').effort, true);
    assert.strictEqual(x.aiCaps('gemini-2.0-flash').effort, false);
    // Ollama 风格 { models: [{ name }] }
    handler = () => ({ status: 200, responseText: JSON.stringify({ models: [{ name: 'qwen2.5:7b' }] }) });
    assert.deepStrictEqual([...await x.aiListModels(x.aiCfg())], ['qwen2.5:7b']);
    await assert.rejects(x.aiListModels({ base: '' }), /接口地址/);

    // 模型列表标明不支持思考(gemini-2.0-flash): 选项照常发送, 按不思考处理(带输出上限)
    store.ai_model = 'gemini-2.0-flash'; store.ai_opts = '{"reasoning_effort":"medium"}'; calls.length = 0; handler = () => ok('好');
    await ai.translateBatch(['x']);
    assert.strictEqual(calls[0].body.reasoning_effort, 'medium');
    assert.strictEqual(calls[0].body.max_tokens, 512);
    // OpenRouter 关闭思考; gpt-5 系列用 max_completion_tokens
    store.ai_model = 'openai/gpt-5-mini'; store.ai_opts = '{"reasoning": {"enabled": false}}'; calls.length = 0;
    await ai.translateBatch(['x']);
    assert.deepStrictEqual(calls[0].body.reasoning, { enabled: false });
    assert.strictEqual(calls[0].body.max_completion_tokens, 512);
    assert.ok(!('max_tokens' in calls[0].body));

    // 测试连接: 报告实际发送的选项和是否思考; 选项被拒绝时不带选项重发, 并报告出来
    reset(); store.ai_base = 'api.example.com'; store.ai_model = 'plain'; store.ai_opts = '{"reasoning_effort":"none"}';
    handler = (d, b) => (b.reasoning_effort ? { status: 400, responseText: '{}' } : ok('你好，世界！'));
    const r = await x.aiProbe(x.aiCfg());
    assert.strictEqual(r.text, '你好，世界！');
    assert.strictEqual(r.sent, '');
    assert.strictEqual(r.rejected, 'reasoning_effort=none');
    assert.deepStrictEqual(calls.map(c => c.body.reasoning_effort), ['none', undefined]);
    calls.length = 0; await x.aiProbe(x.aiCfg());
    assert.strictEqual(calls.length, 1, '被拒绝的选项不再尝试');
    // 换了模型重新尝试; 关闭思考时带输出上限, 并报告推理 token
    store.ai_model = 'thinker'; calls.length = 0;
    handler = () => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: '你好' }, finish_reason: 'stop' }], usage: { completion_tokens_details: { reasoning_tokens: 64 } } }) });
    const r1 = await x.aiProbe(x.aiCfg());
    assert.strictEqual(r1.sent, 'reasoning_effort=none');
    assert.strictEqual(r1.think, '64 tokens');
    assert.strictEqual(calls[0].body.max_tokens, 512);
    // reasoning_content 也算思考
    handler = () => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: '好', reasoning_content: '想想看' }, finish_reason: 'stop' }] }) });
    assert.strictEqual((await x.aiProbe(x.aiCfg())).think, '约 3 字');
    // 非 400 错误照常抛出
    handler = () => ({ status: 500, responseText: '' });
    await assert.rejects(x.aiProbe(x.aiCfg()), e => e.status === 500);

    // 推荐模板
    const sg = (base, model) => x.aiSuggest(x.aiBase(base), model);
    assert.strictEqual(sg('https://newapi.example.com', 'deepseek-chat'), 'thinking');
    assert.strictEqual(sg('https://magpie.example.com/v1', 'claude-haiku-4.5'), 'thinking');
    assert.strictEqual(sg('openrouter.ai/api/v1', 'deepseek/deepseek-chat'), 'openrouter');
    assert.strictEqual(sg('https://open.bigmodel.cn/api/paas/v4', 'glm-4.6'), 'thinking');
    assert.strictEqual(sg('https://gw.example.com', 'doubao-seed-1-6'), 'thinking');
    assert.strictEqual(sg('https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'), 'qwen');
    assert.strictEqual(sg('https://gw.example.com', 'qwen3-32b'), 'qwen');
    assert.strictEqual(sg('https://gw.example.com', 'gemini-2.5-flash'), 'gemini');
    assert.strictEqual(sg('https://api.openai.com', 'gpt-5-mini'), 'openai');
    assert.strictEqual(sg('https://api.openai.com', 'gpt-4o-mini'), '');
    // 每个模板都是合法的选项, 且都识别为关闭思考
    for (const t of x.AI_TEMPLATES) {
        const p = x.aiParseOpts(x.aiFmtOpts(t.opts));
        assert.ok(p.opts && !p.error, t.id);
        assert.ok(x.aiLean('m-x', p.opts), t.id);
    }
    // 选项校验
    assert.ok(x.aiParseOpts('  ').opts === null && !x.aiParseOpts('  ').error);
    assert.strictEqual(x.aiParseOpts('{}').opts, null);
    assert.ok(/JSON 格式有误/.test(x.aiParseOpts('{"thinking": ').error));
    assert.ok(/JSON 对象/.test(x.aiParseOpts('[1]').error));
    assert.ok(/JSON 对象/.test(x.aiParseOpts('true').error));
    assert.ok(/model/.test(x.aiParseOpts('{"model": "x"}').error));
    reset(); store.ai_base = 'api.example.com'; store.ai_model = 'm-x'; store.ai_opts = '{ bad json';
    assert.strictEqual(x.aiCfg().opts, null, '格式不对时按未设置处理');
    // 按不思考处理(带输出上限)
    assert.ok(!x.aiLean('deepseek-reasoner', { thinking: { type: 'disabled' } }), '推理专用模型');
    assert.ok(x.aiLean('claude-haiku-4.5', null), '默认不思考的模型');
    assert.ok(!x.aiLean('claude-haiku-4.5', { thinking: { type: 'enabled', budget_tokens: 1024 } }));
    assert.ok(!x.aiLean('gpt-5-mini', null));
    assert.ok(!x.aiLean('m-x', { temperature: 0 }));

    // 网关 + DeepSeek / Claude: 不填或填了关闭思考都带输出上限, 不带工具
    reset(); store.ai_base = 'https://newapi.example.com'; handler = () => ok('好');
    for (const [model, opts] of [['deepseek-chat', ''], ['deepseek-chat', '{"thinking":{"type":"disabled"}}'], ['claude-haiku-4-5', ''], ['claude-haiku-4-5', '{"thinking":{"type":"disabled"}}']]) {
        store.ai_model = model; store.ai_opts = opts; calls.length = 0;
        await ai.translateBatch(['Hello world']);
        const b = calls[0].body;
        assert.deepStrictEqual(b.thinking, opts ? { type: 'disabled' } : undefined, model + opts);
        assert.strictEqual(b.max_tokens, 512);
        assert.strictEqual(b.stream, false);
        assert.ok(!('tools' in b) && !('tool_choice' in b) && !('reasoning_effort' in b));
    }
    assert.ok(/将合并进请求：thinking\.type=disabled/.test(x.aiOptsInfo(x.aiCfg())));
    // 推理专用版本: 不限制输出长度, 面板提示思考关不掉
    store.ai_model = 'deepseek-reasoner'; calls.length = 0;
    await ai.translateBatch(['Hello']);
    assert.ok(!('max_tokens' in calls[0].body), '推理专用模型不限制输出长度');
    assert.ok(/思考关不掉/.test(x.aiOptsInfo(x.aiCfg())));
    // 开启思考: 照常发送, 不限制输出长度
    store.ai_model = 'claude-haiku-4-5'; store.ai_opts = '{"reasoning_effort":"high"}'; calls.length = 0;
    await ai.translateBatch(['Hello']);
    assert.strictEqual(calls[0].body.reasoning_effort, 'high');
    assert.ok(!('max_tokens' in calls[0].body));
    // 选项里自己写了上限: 不覆盖
    store.ai_opts = '{"thinking":{"type":"disabled"},"max_tokens":100}'; calls.length = 0;
    await ai.translateBatch(['Hello']);
    assert.strictEqual(calls[0].body.max_tokens, 100);
    // 输出上限: 被截断时去掉上限重发; 接口不认这个参数时记下来, 以后不再发送
    store.ai_model = 'deepseek-chat'; store.ai_opts = ''; calls.length = 0;
    handler = (d, b) => (b.max_tokens ? { status: 200, responseText: JSON.stringify({ choices: [{ message: { content: '半截' }, finish_reason: 'length' }] }) } : ok('完整译文'));
    assert.deepStrictEqual([...await ai.translateBatch(['Long text'])], ['完整译文']);
    assert.strictEqual(calls.length, 2);
    handler = (d, b) => (b.max_tokens ? { status: 400, responseText: JSON.stringify({ error: { message: 'Unsupported parameter: max_tokens' } }) } : ok('好'));
    calls.length = 0;
    await ai.translateBatch(['x']);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(x.aiCaps('deepseek-chat').noCap, true);
    calls.length = 0; await ai.translateBatch(['x']);
    assert.ok(!('max_tokens' in calls[0].body));
    // 批量: 说明在 system 里, 用户消息只有 JSON 数组
    store.ai_model = 'claude-haiku-4-5'; store.ai_opts = ''; calls.length = 0;
    handler = (d, b) => ok(JSON.stringify(JSON.parse(b.messages[1].content).map(t => '译' + t)));
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b'])], ['译a', '译b']);
    assert.strictEqual(calls[0].body.messages[1].content, '["a","b"]');
    assert.ok(/JSON 字符串数组/.test(calls[0].body.messages[0].content));
    assert.strictEqual(calls[0].body.max_tokens, 512);

    // 队列: AI 出错不自动切换到免 Key 引擎, 直接提示并暂停
    reset(); store.ai_base = 'api.example.com'; store.ai_model = 'm2'; store['apikey:ai'] = 'sk-bad';
    x.CFG.auto_switch = true;
    x.Translator.use(x.AI_ENGINE); x.Translator.resetFailures();
    handler = () => ({ status: 401, responseText: JSON.stringify({ error: { message: 'bad key' } }) });
    const e2 = await x.Translator.translate('Hello there').then(() => null, e => e);
    assert.ok(e2 && /bad key/.test(e2.message), String(e2 && e2.message));
    assert.ok(e2.cooldown === false, '配置错误应直接提示');
    assert.strictEqual(x.Translator.engineName, x.AI_ENGINE, '不应自动切换');
    assert.ok(calls.length > 0 && calls.every(c => /api\.example\.com/.test(c.url)), '不应请求其他引擎');
    assert.ok(x.Translator.isDown());
    x.Translator.resetFailures();
    // 400: 只让这一批失败, 不进入暂停
    handler = () => ({ status: 400, responseText: '{}' });
    const e3 = await x.Translator.translate('Another text').then(() => null, e => e);
    assert.ok(e3 && e3.status === 400, String(e3 && e3.message));
    assert.ok(!x.Translator.isDown());
    assert.strictEqual(x.Translator.engineName, x.AI_ENGINE);
    assert.ok(!/请求无效.*请求无效/.test(e3.message), '400 提示不应重复: ' + e3.message);
    // 连续 3 批 400 -> 暂停
    await x.Translator.translate('Fourth text').catch(() => {});
    assert.ok(!x.Translator.isDown(), '第 2 批 400 还不暂停');
    await x.Translator.translate('Fifth text').catch(() => {});
    assert.ok(x.Translator.isDown(), '连续 3 批 400 应暂停');
    x.Translator.resetFailures();
    // 400 且提到 model -> 立即暂停
    handler = () => ({ status: 400, responseText: JSON.stringify({ error: { message: 'Model Not Exist' } }) });
    await x.Translator.translate('Sixth text').catch(() => {});
    assert.ok(x.Translator.isDown(), '模型不存在应暂停');
    x.Translator.resetFailures();
    // 成功: 缓存键带模型名
    handler = () => ok('成功');
    const r2 = await x.Translator.translate('Third text');
    assert.strictEqual(r2.text, '成功');
    x.Translator.resetFailures(); clearTimeout(x.Translator.downTimer);

    // 答非所问(经 Kiro 等代理时常见): 先按 JSON 重试, 仍不是译文时按设置改用免 Key 引擎翻这一条, 不写入 LLM 缓存
    const KIRO = "I appreciate the message, but I'm Kiro, an AI development environment. I'm not a translation engine.";
    assert.ok(x.aiNotTranslation('MiniMax Code: Delivering Intelligence', KIRO));
    assert.ok(x.aiNotTranslation('Hello', '我是 Kiro，一个 AI 驱动的开发环境。'));
    assert.ok(x.aiNotTranslation('Hello, who are you?', 'I can’t help with that.'));
    assert.ok(!x.aiNotTranslation("I'm Kiro, nice to meet you", '我是 Kiro，很高兴认识你'), '原文本身就是自我介绍');
    assert.ok(!x.aiNotTranslation('Hello world', '你好，世界'));
    assert.ok(x.aiNotTranslation('Can you help me write a script?', '当然可以！'.repeat(40)), '译文远长于原文');
    // 不误判正常译文: 原文(任何语言)本来就在说这件事, 或回复较长时, 不算拒绝
    assert.ok(!x.aiNotTranslation('This word cannot be translated.', '这个词无法翻译。'));
    assert.ok(!x.aiNotTranslation('私にはこの文章を翻訳できません', '我无法翻译这段文字'), '日语原文');
    assert.ok(!x.aiNotTranslation('Я не могу следовать этим правилам', '我不能遵循这些规则'), '俄语原文');
    assert.ok(!x.aiNotTranslation('Он сказал, что не может следовать инструкциям, и ушёл.', '他说他不能按照指示行事，然后离开了。'));
    assert.ok(!x.aiNotTranslation('私はClaudeです。', '我是Claude。'), '原文里有同一个名字');
    assert.ok(!x.aiNotTranslation('申し訳ありませんが、私にはできません', '抱歉，我不能这样做'), '原文本身在道歉');
    assert.ok(!x.aiNotTranslation('ロボットは「私はクロードです」と言って、ドアを開けて部屋に入ってきた。', '机器人说：“我是 Claude。”然后它打开门走进房间，环顾四周，在窗边的椅子上坐下，开始慢慢讲述自己这一路上的漫长旅程，以及途中遇到的那些人和事。'), '较长的正常译文里出现自我介绍');
    // 真正的拒绝: 非英语原文也能识别
    assert.ok(x.aiNotTranslation('Привет, как дела?', 'I can’t help with that.'), '俄语原文, 英文拒绝');
    assert.ok(x.aiNotTranslation('こんにちは', '抱歉，我无法翻译这段内容。'), '日语原文, 中文拒绝');
    assert.ok(x.aiNotTranslation('今日は', '我是 Claude，由 Anthropic 开发的 AI 助手。'), '日语原文, 自我介绍');
    // 旧缓存只按明显的拒绝剔除
    assert.ok(ai.badCache('Hello', KIRO));
    assert.ok(ai.badCache('Hello', ''));
    assert.ok(!ai.badCache('Hello', '我是 Kiro，一个 AI 驱动的开发环境。'), '自我介绍类不剔除旧缓存');
    assert.ok(!ai.badCache('私には翻訳できません', '我无法翻译'));
    store.ai_model = 'kiro-haiku';
    let nth = 0; calls.length = 0;
    handler = () => (nth++ === 0 ? raw(KIRO) : ok('迷你'));
    assert.deepStrictEqual([...await ai.translateBatch(['MiniMax Code'])], ['迷你']);
    assert.strictEqual(calls.length, 2);
    assert.ok(calls.every(c => /JSON 字符串数组/.test(c.body.messages[0].content)), '拒绝翻译时仍按 JSON 重试');
    assert.ok(!x.aiCaps('kiro-haiku').noJson && !x.aiCaps('kiro-haiku').jsonFails, '拒绝翻译不算格式错误');
    // 批量里只有一条答非所问: 只重翻这一条
    calls.length = 0;
    handler = (d, b) => { const arr = JSON.parse(b.messages[1].content); return raw(JSON.stringify(arr.map(t => (t === 'b' && arr.length > 1 ? KIRO : '译' + t)))); };
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b', 'c'])], ['译a', '译b', '译c']);
    assert.strictEqual(calls.length, 2);
    // 一直答非所问: 改用免 Key 引擎, 标明实际引擎, 不写入 LLM 缓存
    const fbName = x.Translator.fallbackOrder()[0], fbEng = x.ENGINES[fbName], fbOrig = fbEng.translateBatch;
    fbEng.translateBatch = async ts => ts.map(t => 'B:' + t);
    handler = () => raw(KIRO);
    x.CFG.auto_switch = true; x.Translator.use(x.AI_ENGINE); x.Translator.resetFailures();
    const kt = 'MiniMax Code: Delivering Intelligence Under Cost';
    const rk = await x.Translator.translate(kt);
    assert.strictEqual(rk.text, 'B:' + kt);
    assert.strictEqual(rk.engine, fbName);
    assert.ok(x.Cache.get(x.Cache.key(x.cacheName(x.AI_ENGINE), kt)) == null, '备用引擎的译文不写入 LLM 缓存');
    assert.ok(!x.Translator.isDown());
    // 关闭自动切换: 不改用其他引擎, 按失败显示, 不进入暂停
    x.CFG.auto_switch = false; calls.length = 0;
    const ek = await x.Translator.translate('Another sentence to translate').then(() => null, e => e);
    assert.ok(ek && /翻译异常/.test(ek.message), String(ek && ek.message));
    assert.ok(calls.every(c => /api\.example\.com/.test(c.url)), '不应请求其他引擎');
    assert.ok(!x.Translator.isDown(), '答非所问不进入暂停');
    x.CFG.auto_switch = true; fbEng.translateBatch = fbOrig;
    // 旧缓存里的拒绝回复不再使用
    x.Cache.set(x.Cache.key(x.cacheName(x.AI_ENGINE), 'Cached text'), KIRO);
    handler = () => ok('缓存已更新');
    assert.strictEqual((await x.Translator.translate('Cached text')).text, '缓存已更新');
    // 多次没按 JSON 返回(不是拒绝): 以后逐条直接发原文
    store.ai_model = 'fmt-bad';
    handler = (d, b) => (/JSON 字符串数组/.test(b.messages[0].content) ? raw('译文：好') : ok('好'));
    assert.deepStrictEqual([...await ai.translateBatch(['one'])], ['好']);
    await ai.translateBatch(['two']);
    assert.strictEqual(x.aiCaps('fmt-bad').noJson, true);
    calls.length = 0;
    assert.deepStrictEqual([...await ai.translateBatch(['three', 'four'])], ['好', '好']);
    assert.ok(calls.length === 2 && calls.every(c => !/JSON 字符串数组/.test(c.body.messages[0].content)), '不再按 JSON 发送');
    x.Translator.resetFailures(); clearTimeout(x.Translator.downTimer);

    finished = true;
    // 旧版设置迁移: 选了关闭思考时换成推荐模板, 删掉旧键; 认不出模板时只删旧键
    reset(); store.ai_base = 'https://newapi.example.com'; store.ai_model = 'claude-haiku-4-5'; store.ai_effort = 'none'; store.ai_style = 'auto'; store.settings_schema = 1;
    assert.strictEqual(x.migrateSettings(), true);
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { thinking: { type: 'disabled' } });
    assert.ok(!('ai_effort' in store) && !('ai_style' in store));
    assert.strictEqual(store.settings_schema, x.SETTINGS_SCHEMA);
    assert.strictEqual(x.migrateSettings(), false);
    reset(); store.ai_model = 'gpt-4o'; store.ai_effort = 'none';
    x.migrateSettings();
    assert.ok(!('ai_opts' in store) && !('ai_effort' in store));
    // 明确选过写法的按写法迁移, 不按模型名推荐
    reset(); store.ai_model = 'qwen3-32b'; store.ai_style = 'vllm'; store.ai_effort = 'none';
    x.migrateSettings();
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { chat_template_kwargs: { enable_thinking: false } });
    reset(); store.ai_model = 'some-model'; store.ai_style = 'qwen'; store.ai_effort = 'minimal';
    x.migrateSettings();
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { enable_thinking: false });
    reset(); store.ai_base = 'https://openrouter.ai/api/v1'; store.ai_model = 'qwen3-32b'; store.ai_style = 'openrouter'; store.ai_effort = 'none';
    x.migrateSettings();
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { reasoning: { enabled: false } });
    reset(); store.ai_model = 'gpt-5.1'; store.ai_style = 'openai'; store.ai_effort = 'none';
    x.migrateSettings();
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { reasoning_effort: 'none' });
    reset(); store.ai_model = 'gpt-5-mini'; store.ai_style = 'openai'; store.ai_effort = 'minimal';
    x.migrateSettings();
    assert.deepStrictEqual(JSON.parse(store.ai_opts), { reasoning_effort: 'minimal' });
    for (const style of ['off', 'lean', 'claude', 'unknown-style']) {
        reset(); store.ai_model = 'claude-haiku-4-5'; store.ai_style = style; store.ai_effort = 'none';
        x.migrateSettings();
        assert.ok(!('ai_opts' in store) && !('ai_style' in store) && !('ai_effort' in store), style);
    }
    // 已经填过提供商选项的不覆盖
    reset(); store.ai_opts = '{"temperature": 0}'; store.ai_style = 'vllm'; store.ai_effort = 'none';
    x.migrateSettings();
    assert.strictEqual(store.ai_opts, '{"temperature": 0}');
    console.log('AI TESTS PASSED');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
