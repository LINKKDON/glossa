// 直播聊天限流、Steam 日期行识别、设置迁移
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'dist', 'glossa.user.js'), 'utf8');
const store = {};
const ctx = {
    __TEST__: true, console, setTimeout, clearTimeout, setInterval, clearInterval, TextEncoder, TextDecoder, URL,
    GM_getValue: (k, d) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : d),
    GM_setValue: (k, v) => { store[k] = v; },
    GM_deleteValue: k => { delete store[k]; },
    GM_xmlhttpRequest() {}, GM_registerMenuCommand() {}, GM_addValueChangeListener() {},
    location: { href: 'https://www.twitch.tv/somechannel' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { ChatBudget, claimed, MARK, RE_DATE_LINE, migrateSettings, SETTINGS_SCHEMA, rules, Scanner, Translator, DEFAULT_ENGINE };', ctx);
const x = ctx.__x;
const same = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); // 数组来自 vm 上下文, 原型不同, 按 JSON 比较

// 直播聊天: 只有聊天类位置受限流
const chatOpts = x.rules.flatMap(r => r.options.filter(o => o.chat).map(o => r.id + '.' + o.id));
same([...chatOpts].sort(), ['twitch.chat', 'yt-livechat.chat']);

// 限流: 10 秒 30 条, 超出时跳过最旧的、保留最新的(pick 接收 process() 返回的待翻译项)
const els = n => Array.from({ length: n }, (_, i) => ({ el: { i, dataset: {} } }));
x.ChatBudget.stamps = [];
let batch = els(20);
assert.strictEqual(x.ChatBudget.pick(batch).length, 20);
batch = els(25);
const kept = x.ChatBudget.pick(batch);
assert.strictEqual(kept.length, 10, '额度只剩 10 条');
same(kept.map(e => e.el.i), [15, 16, 17, 18, 19, 20, 21, 22, 23, 24], '保留最新的消息');
assert.ok(batch.slice(0, 15).every(e => e.el.dataset[x.MARK] === 'skipped' && x.claimed.has(e.el)), '跳过的消息被标记, 之后不再处理');
assert.strictEqual(x.ChatBudget.pick(els(5)).length, 0, '额度用完');
// 命中缓存的消息不占额度, 额度用完时也照常显示
const cached = els(3).map(e => Object.assign(e, { free: true }));
assert.strictEqual(x.ChatBudget.pick([...cached, ...els(2)]).length, 3);
assert.strictEqual(x.ChatBudget.stamps.length, 30, '缓存命中不计数');
x.ChatBudget.stamps = x.ChatBudget.stamps.map(t => t - 11000); // 窗口过去后恢复
assert.strictEqual(x.ChatBudget.pick(els(5)).length, 5);

// 扫描: 内容为空的聊天消息(表情、尚未加载)不认领、不占额度
const twitch = x.rules.find(r => r.id === 'twitch');
const chatOpt = twitch.options.find(o => o.chat);
const emptyEls = Array.from({ length: 40 }, () => ({ dataset: {}, isConnected: true }));
const fakeRule = Object.assign({}, twitch, { options: [Object.assign({}, chatOpt, { selector: () => emptyEls, textGetter: () => '' })] });
x.Translator.use(x.DEFAULT_ENGINE);
x.ChatBudget.stamps = [];
x.Scanner.rule = fakeRule;
for (let i = 0; i < 5; i++) x.Scanner.scan();
assert.strictEqual(x.ChatBudget.stamps.length, 0, '空消息不占额度');
assert.ok(emptyEls.every(e => !e.dataset[x.MARK] && !x.claimed.has(e)), '空消息不认领, 内容加载后再处理');

// 扫描: 关闭翻译时只做列表标题清理, 不读取其他位置
let cleaned = 0, read = 0;
const cleanup = force => { if (force === true) cleaned++; return []; };
cleanup.cleanup = true;
const offRule = Object.assign({}, twitch, { options: [
    Object.assign({}, chatOpt, { selector: cleanup }),
    Object.assign({}, chatOpt, { selector: () => { read++; return []; } }),
] });
x.Translator.use(null);
x.Scanner.rule = offRule;
x.Scanner.scan();
assert.strictEqual(cleaned, 1, '关闭翻译时仍清理列表标题');
assert.strictEqual(read, 0, '关闭翻译时不读取待翻译元素');
x.Scanner.rule = null;

// YouTube 移动版规则匹配
const ytm = x.rules.find(r => r.id === 'yt-mobile').matcher;
for (const u of ['https://m.youtube.com/', 'https://m.youtube.com/results?search_query=a', 'https://m.youtube.com/watch?v=abc']) assert.ok(ytm.test(u), u);
for (const u of ['https://m.youtube.com/embed/x', 'https://www.youtube.com/watch?v=abc']) assert.ok(!ytm.test(u), u);

// Steam 活动标题旁的日期行(不翻译)
for (const t of ['Wednesday, December 9, 2026 @ 10:00am', 'Mon, Dec 9', 'December 9, 2026', '9 Dec', '9. Dezember 2026', '2026年12月9日 周三 10:00', '12月9日', '12월 9일', '2026-12-09 10:00', '2026/12/09']) {
    assert.ok(x.RE_DATE_LINE.test(t), '应识别为日期: ' + t);
}
for (const t of ['This update brings new maps and a lot of fixes for everyone', 'Patch notes for the winter update are now live', '冬季更新现已上线，新增两张地图和大量修复']) {
    assert.ok(!x.RE_DATE_LINE.test(t), '不应识别为日期: ' + t);
}
// 日期开头的标题/摘要不能被当成日期行
for (const t of ['12月9日アップデート：新マップと多数の修正を追加', '2026/12/09 冬季アップデート配信開始のお知らせ', 'Episode 12 @ PAX West: come see our new trailer', '12月9日更新：新增地图与平衡性调整']) {
    assert.ok(!x.RE_DATE_LINE.test(t), '不应识别为日期: ' + t);
}
for (const t of ['Dec 9, 2026, 10:00 AM PST', '12月9日（水）午後 7:00', '2026.12.09 (周三)', 'Thursday, December 10 @ 5pm',
    'Dec 9 @ 10:00am - Dec 16 @ 10:00am PST', 'Dec 9 @ 10:00am - 12:00pm', 'Dec 9, 2026, 10:00 AM GMT+5:30', '12월 9일 (수)']) {
    assert.ok(x.RE_DATE_LINE.test(t), '应识别为日期: ' + t);
}

// 设置迁移: 首次运行记录版本, 之后不再执行
assert.strictEqual(x.migrateSettings(), true);
assert.strictEqual(store.settings_schema, x.SETTINGS_SCHEMA);
assert.strictEqual(x.migrateSettings(), false);

console.log('scanner-extras: ALL PASSED');
