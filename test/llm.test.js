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
        const r = handler(d, body);
        setTimeout(() => d.onload(r), 0);
    },
    GM_registerMenuCommand() {}, GM_addValueChangeListener() {},
    location: { href: 'https://store.steampowered.com/app/108600/' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { aiBase, aiCfg, parseAiList, aiCall, aiListModels, aiProbe, aiCaps, cacheName, ENGINES, AI_ENGINE, Translator, markFatalForKeyed, resolveEngineName, DEFAULT_ENGINE, shortEngine, TranslateError, CFG, aiFuzzyFilter, rules, siteLabel, ruleLabel, siteOf, SITES };', ctx);
const x = ctx.__x;
const ok = text => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }) });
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

    // 思考程度 400 回退并记录
    calls.length = 0; store.ai_effort = 'high';
    handler = (d, b) => (b.reasoning_effort ? { status: 400, responseText: JSON.stringify({ error: { message: 'Unrecognized request argument: reasoning_effort' } }) } : ok('世界'));
    assert.deepStrictEqual([...await ai.translateBatch(['World'])], ['世界']);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0].body.reasoning_effort, 'high');
    assert.ok(!('reasoning_effort' in calls[1].body));
    assert.deepStrictEqual([...x.aiCaps('m1').rejected], ['high']);
    calls.length = 0;
    await ai.translateBatch(['World']);
    assert.strictEqual(calls.length, 1, '被拒绝的档位不再发送');
    assert.ok(!('reasoning_effort' in calls[0].body));
    // 换一档仍会发送
    calls.length = 0; store.ai_effort = 'low'; handler = () => ok('好');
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
    delete store.ai_effort; calls.length = 0;
    handler = (d, b) => { const m = b.messages[1].content; const arr = JSON.parse(m.slice(m.indexOf('['))); return ok('```json\n' + JSON.stringify(arr.map(t => '译' + t)) + '\n```'); };
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b', 'c'])], ['译a', '译b', '译c']);
    assert.strictEqual(calls.length, 1);
    // 批量: 格式不对 -> 逐条
    calls.length = 0;
    handler = (d, b) => { const m = b.messages[1].content; return /^下面是一个 JSON/.test(m) ? ok('抱歉我只能翻译一条') : ok('译' + m); };
    assert.deepStrictEqual([...await ai.translateBatch(['a', 'b', 'c', 'd', 'e'])], ['译a', '译b', '译c', '译d', '译e']);
    assert.strictEqual(calls.length, 6);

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

    // 测试连接: 400 -> 记为不支持思考程度
    reset(); store.ai_base = 'api.example.com'; store.ai_model = 'plain';
    handler = (d, b) => (b.reasoning_effort ? { status: 400, responseText: '{}' } : ok('你好，世界！'));
    const r = await x.aiProbe(x.aiCfg());
    assert.strictEqual(r.text, '你好，世界！');
    assert.strictEqual(x.aiCaps('plain').effort, false);
    assert.strictEqual(x.aiCaps('plain').src, 'probe');
    // 接受 -> 支持
    store.ai_model = 'thinker'; handler = () => ok('你好');
    await x.aiProbe(x.aiCfg());
    assert.strictEqual(x.aiCaps('thinker').effort, true);
    // 已标记不支持的模型: 设置了档位也不发送
    store.ai_model = 'plain'; store.ai_effort = 'medium'; calls.length = 0; handler = () => ok('好');
    await ai.translateBatch(['x']);
    assert.ok(!('reasoning_effort' in calls[0].body));
    // 非 400 错误照常抛出
    handler = () => ({ status: 500, responseText: '' });
    await assert.rejects(x.aiProbe(x.aiCfg()), e => e.status === 500);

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

    finished = true;
    console.log('AI TESTS PASSED');
})().catch(e => { console.error('FAIL', e); process.exit(1); });
