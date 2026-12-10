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
    location: { href: 'https://store.steampowered.com/app/108600/' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { siteOf, siteKey, shortEngine, siteSetting, optionSetting, resolveEngineName, GetActiveRule, rules, CFG, ENGINES, OFF_ENGINE, DEFAULT_ENGINE, BASE_OPTIONS, detectLang, shouldSkip };', ctx);
const x = ctx.__x;

const labels = Object.keys(x.ENGINES).concat(['未知引擎']).map(n => `${n} → ${x.shortEngine(n)}`);
console.log('标签:', labels.join(' | '));
assert.strictEqual(x.shortEngine('必应翻译'), 'Bing');
assert.strictEqual(x.shortEngine('谷歌翻译'), 'Google');
assert.strictEqual(x.shortEngine('有道翻译mobile'), 'Youdao');
assert.strictEqual(x.shortEngine('彩云小译'), 'Caiyun');
assert.strictEqual(x.shortEngine('AI翻译'), 'LLM');
assert.strictEqual(x.shortEngine('某个新引擎'), '某个新引擎');
for (const n of Object.keys(x.ENGINES)) assert.ok(/^[A-Za-z ]+$/.test(x.shortEngine(n)), '引擎标签应为英文: ' + n);

// 语言检测: 中文夹带代码/英文术语仍判为中文(GitHub 常见), 英文夹少量中文仍判为外文
const zh = [
    '修复 TypeScript 类型错误',
    '在 config.yaml 里设置 api_key 和 base_url',
    '运行 npm install 后再执行 npm run build 即可',
    '这个 PR 解决了 Windows 下 path 分隔符的问题',
    '支持 React 18 和 Next.js 14',
    '感谢反馈，已经在 v1.2.0 中修复',
];
for (const s of zh) assert.strictEqual(x.detectLang(s), 'zh', '应判为中文: ' + s);
const other = [
    'Fix bug in 登录 page when user clicks the button',
    'Thanks 张三 for the PR',
    'This is a plain English sentence.',
    'Added support for 中文 input method editors on Linux',
    "I'm visiting 北京大学 tomorrow",
    'Price is 5×3÷2 中',
];
for (const s of other) assert.strictEqual(x.detectLang(s), 'other', '应判为外文: ' + s);
assert.strictEqual(x.detectLang('修复 bug'), 'zh');
assert.strictEqual(x.detectLang('fix: 修复 bug'), 'zh');
assert.strictEqual(x.detectLang('求 PR'), 'zh');
assert.strictEqual(x.detectLang('更新 README'), 'zh');
assert.strictEqual(x.detectLang('Café résumé naïve'), 'other');
assert.strictEqual(x.detectLang('這個問題還沒有解決，請幫忙看看'), 'zh-tw');
assert.strictEqual(x.detectLang('これはテストです'), 'ja');
assert.strictEqual(x.detectLang('이것은 테스트입니다'), 'ko');
assert.strictEqual(x.detectLang('12345 !!!'), 'none');

const rule = x.GetActiveRule();

// Nexus Mods 模组列表卡片的简介: 与列表标题一样走复用检测, 但不受「翻译标题」开关控制
const nexusOpt = x.rules.find(r => r.id === 'nexus-mods').options.find(o => o.id === 'list-summary');
assert.ok(nexusOpt && nexusOpt.selector.cleanup && nexusOpt.noReplace && !nexusOpt.title, 'Nexus 列表简介');
assert.strictEqual(rule.name, 'steam商店评测');
const opt = rule.options.find(o => o.name === '关于此游戏');
assert.ok(opt && !opt.noPending); // 按段落翻译, 每段都有「翻译中」动画
assert.ok(rule.options.find(o => o.name === '活动详情').noReplace);
assert.strictEqual(x.rules.find(r => r.name === 'steam新闻').matcher.test('https://store.steampowered.com/news/app/108600/view/1'), true);

// 三级覆盖: 翻译位置 > 网站 > 全局
assert.strictEqual(x.optionSetting('show_info', rule, opt), true);
store['site:steam:show_info'] = false;
assert.strictEqual(x.siteSetting('show_info', rule), false);
assert.strictEqual(x.optionSetting('show_info', rule, opt), false);
store[`opt:${rule.id}.${opt.id}:show_info`] = true;
assert.strictEqual(x.optionSetting('show_info', rule, opt), true);
delete store[`opt:${rule.id}.${opt.id}:show_info`];
delete store['site:steam:show_info'];
assert.strictEqual(x.optionSetting('show_info', rule, opt), true);
assert.strictEqual(x.siteSetting('show_info', null), x.CFG.show_info);

// 引擎: 网站单独指定 > 全局; 无效值回退全局
store.translate_choice = '彩云小译';
assert.strictEqual(x.resolveEngineName(rule), '彩云小译');
store['site:steam:translate_choice'] = '谷歌翻译';
assert.strictEqual(x.resolveEngineName(rule), '谷歌翻译');
assert.strictEqual(x.resolveEngineName(null), '彩云小译');
store['site:steam:translate_choice'] = x.OFF_ENGINE;
assert.strictEqual(x.resolveEngineName(rule), x.OFF_ENGINE);
store['site:steam:translate_choice'] = '已下线的引擎';
assert.strictEqual(x.resolveEngineName(rule), '彩云小译');

const siteKeys = Object.entries(x.BASE_OPTIONS).filter(([, d]) => d.site).map(([k]) => k);
console.log('可按网站设置:', siteKeys.join(', '));
// 同站规则共用本站设置
const community = x.rules.find(r => r.name === 'steam社区');
assert.strictEqual(x.siteOf(community), 'steam');
assert.strictEqual(x.siteOf(x.rules.find(r => r.name === 'youtube 直播聊天')), 'youtube');
assert.strictEqual(x.siteOf(x.rules.find(r => r.name === 'hacker news')), 'hn');
store['site:steam:show_info'] = false;
assert.strictEqual(x.siteSetting('show_info', community), false);
// 旧版字符串值兼容
store['site:steam:show_info'] = 'false';
assert.strictEqual(x.siteSetting('show_info', rule), false);
store['site:steam:show_info'] = 'true';
assert.strictEqual(x.siteSetting('show_info', rule), true);
delete store['site:steam:show_info'];
// 多引擎分段标签
assert.strictEqual(x.shortEngine('必应翻译 + 谷歌翻译'), 'Bing + Google');
console.log('ALL TESTS PASSED');
