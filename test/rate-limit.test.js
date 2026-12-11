// 429 退避放回队首 / 逐条回退的错误分类 / 换引擎恢复并发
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
        calls.push({ url: d.url, body, at: Date.now() });
        const r = handler(d, body);
        setTimeout(() => d.onload(r), 5);
    },
    GM_registerMenuCommand() {}, GM_addValueChangeListener() {},
    location: { href: 'https://store.steampowered.com/app/108600/' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { ENGINES, AI_ENGINE, Translator, CFG, DEFAULT_ENGINE };', ctx);
const x = ctx.__x;
const T = x.Translator;
const ok = text => ({ status: 200, responseText: JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }) });
const lastMsg = body => (body && body.messages ? body.messages[body.messages.length - 1].content : '');
const setup = () => {
    for (const k of Object.keys(store)) delete store[k];
    calls.length = 0;
    store.ai_base = 'api.example.com'; store.ai_model = 'rl-model'; store['apikey:ai'] = 'sk-x';
    x.CFG.auto_switch = true;
    T.use(x.AI_ENGINE); T.resetFailures();
};

// Promise 永远不结束时进程会以退出码 0 静默退出, 这里把没跑完算作失败
let finished = false;
process.on('exit', code => { if (!finished && code === 0) { console.error('FAIL: 测试没有跑完'); process.exitCode = 1; } });

(async () => {
    // 1. 429 + Retry-After: 放回队首、释放名额, 等待后重试成功; 并发减半
    setup();
    let n = 0;
    // 单条也按 JSON 数组发送: 按同样格式回复, 免得格式不对再逐条重发
    handler = (d, body) => (++n === 1 ? { status: 429, responseText: '{}', responseHeaders: 'Retry-After: 1\r\n' } : ok(/JSON 字符串数组/.test(body.messages[0].content) ? '["好"]' : '好'));
    const t0 = Date.now();
    const r1 = await T.translate('Rate limited text');
    assert.strictEqual(r1.text, '好');
    assert.strictEqual(calls.length, 2, '429 后只重试一次: ' + calls.length);
    assert.ok(calls[1].at - calls[0].at >= 900, '应按 Retry-After 等待: ' + (calls[1].at - calls[0].at));
    assert.ok(Date.now() - t0 < 3000);
    assert.strictEqual(T.limit, 3, '并发应减半: ' + T.limit);
    assert.strictEqual(T.active, 0, '等待期间应释放名额');
    assert.ok(!T.isDown());
    // 换引擎/手动重试恢复并发
    T.switchTo(x.DEFAULT_ENGINE); T.switchTo(x.AI_ENGINE);
    assert.strictEqual(T.maxConc(), 6, '换引擎后应恢复并发');
    T.throttle(); T.resetFailures();
    assert.strictEqual(T.maxConc(), 6, '重试失败项后应恢复并发');

    // 2. 429 期间新请求也暂停, 同一批连续 4 次 429 才暂停 15 秒
    setup();
    handler = () => ({ status: 429, responseText: '{}', responseHeaders: 'Retry-After: 0\r\n' });
    T.holdUntil = 0;
    const t2 = Date.now();
    const e2 = await T.translate('Always limited').then(() => null, e => e);
    assert.ok(e2, '应失败');
    assert.strictEqual(calls.length, 5, '首发 + 4 次退避重试: ' + calls.length);
    assert.ok(T.isDown(), '连续限流应暂停');
    assert.ok(e2.cooldown === true, '限流暂停属冷却类, 不逐条报错');
    assert.ok(Date.now() - t2 > 4000 * (1 + 2 + 3 + 4) - 2000, '无 Retry-After 秒数时按 4/8/12/16 秒退避: ' + (Date.now() - t2));
    T.resetFailures();

    // 3. 批量格式不对 -> 逐条: 单条 400 只让这一条失败, 其余成功
    setup();
    const texts3 = ['Alpha one', 'Beta two', 'Gamma three'];
    handler = (d, body) => {
        const m = lastMsg(body);
        if (m === 'Beta two') return { status: 400, responseText: JSON.stringify({ error: { message: 'content rejected' } }) };
        if (texts3.includes(m)) return ok('译:' + m);
        return ok('not json at all');
    };
    const r3 = await Promise.allSettled(texts3.map(t => T.translate(t)));
    assert.strictEqual(r3[0].status, 'fulfilled', String(r3[0].reason && r3[0].reason.message));
    assert.strictEqual(r3[0].value.text, '译:Alpha one');
    assert.strictEqual(r3[2].value.text, '译:Gamma three');
    assert.strictEqual(r3[1].status, 'rejected', '被拒的那条应报错');
    assert.ok(/翻译异常/.test(r3[1].reason.message), r3[1].reason.message);
    assert.ok(!T.isDown(), '单条被拒不暂停');

    // 4. 逐条时 5xx: 抛给上层重试, 仍失败则暂停(不当成功)
    setup();
    const texts4 = ['Delta four', 'Epsilon five'];
    handler = (d, body) => (texts4.includes(lastMsg(body)) ? { status: 503, responseText: '' } : ok('garbage'));
    const r4 = await Promise.allSettled(texts4.map(t => T.translate(t)));
    assert.ok(r4.every(r => r.status === 'rejected'), '5xx 不应当成功');
    assert.ok(T.isDown(), '5xx 重试仍失败应暂停');
    T.resetFailures();

    // 5. 逐条全部 400: 按整批失败
    setup();
    const texts5 = ['Zeta six', 'Eta seven'];
    handler = (d, body) => (texts5.includes(lastMsg(body)) ? { status: 400, responseText: '{}' } : ok('garbage'));
    const r5 = await Promise.allSettled(texts5.map(t => T.translate(t)));
    assert.ok(r5.every(r => r.status === 'rejected' && r.reason.status === 400), r5.map(r => r.reason && r.reason.message).join(' | '));
    assert.ok(!T.isDown(), '一批 400 不暂停');

    T.resetFailures(); clearTimeout(T.downTimer); clearTimeout(T.holdTimer);
    finished = true;
    console.log('RL TESTS PASSED');
    process.exit(0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
