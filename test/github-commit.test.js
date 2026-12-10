// GitHub 提交详情页: 提交说明的折行拼接与规则位置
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
    location: { href: 'https://github.com/LINKKDON/dsh-docker/commit/68cbaf6' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
};
ctx.window = ctx; ctx.top = ctx; ctx.self = ctx;
ctx.document = { location: ctx.location };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.__x = { commitBodyText, rules };', ctx);
const x = ctx.__x;
const body = s => x.commitBodyText({ innerText: s });

// 72 列硬换行的列表: 每条拼回一行
const raw = [
    '- A manual run with an explicit dsh_version no longer moves the latest',
    '  tag; only an npm-resolved build does.',
    '- Validate the resolved version as plain semver before it reaches',
    '  GITHUB_OUTPUT, image tags and build args.',
    '- Build amd64/arm64 locally first and smoke-test them: amd64 actually',
    '  starts dsh web (healthy, published port answers HTTP, token URL uses',
    '  --public-url), arm64 checks the CLI and writable prefix under QEMU.',
    '  The multi-arch push only runs after both pass and reuses the cache.',
].join('\n');
assert.strictEqual(body(raw), [
    '- A manual run with an explicit dsh_version no longer moves the latest tag; only an npm-resolved build does.',
    '- Validate the resolved version as plain semver before it reaches GITHUB_OUTPUT, image tags and build args.',
    '- Build amd64/arm64 locally first and smoke-test them: amd64 actually starts dsh web (healthy, published port answers HTTP, token URL uses --public-url), arm64 checks the CLI and writable prefix under QEMU. The multi-arch push only runs after both pass and reuses the cache.',
].join('\n'), '续行(含以 -- 开头的选项名)并入上一条');

// 普通段落 + 空行 + 编号列表 + 尾注
assert.strictEqual(body('Rework the cache layer so that\nentries expire.\n\n1. First step\n   continues here\n2) Second\nNote: still part of item 2\n\nSigned-off-by: A <a@b.c>\nCo-authored-by: B <b@c.d>\nFixes: #12'),
    'Rework the cache layer so that entries expire.\n\n1. First step continues here\n2) Second Note: still part of item 2\n\nSigned-off-by: A <a@b.c>\nCo-authored-by: B <b@c.d>\nFixes: #12');

// 多个空行压成一个, 首尾空白去掉; \r\n 也能处理
assert.strictEqual(body('\r\nA\r\nb\r\n\r\n\r\n\r\nC\r\n'), 'A b\n\nC');

// GitHub 规则里有提交标题/提交说明两个位置, 标题受「翻译标题」开关控制
const gh = x.rules.find(r => r.id === 'github');
assert.ok(gh.matcher.test('https://github.com/LINKKDON/dsh-docker/commit/68cbaf6'));
const ids = gh.options.map(o => o.id);
assert.ok(ids.includes('commit-title') && ids.includes('commit-body'));
assert.ok(['title', 'noReplace', 'compact'].every(k => gh.options.find(o => o.id === 'commit-title')[k]), '标题: 译文紧跟原文, 不替换');
assert.ok(gh.options.find(o => o.id === 'commit-body').noReplace, '说明里常有代码/命令, 始终保留原文');
assert.strictEqual(gh.options.find(o => o.id === 'commit-body').textGetter, x.commitBodyText);

// 选择器按 CSS Modules 前缀锚定, 不做子串匹配
const seen = [];
ctx.document.querySelectorAll = sel => { seen.push(sel); return []; };
for (const id of ['commit-title', 'commit-body']) gh.options.find(o => o.id === id).selector();
const C = ':is([class^=commitMessageContainer_],[class*=" commitMessageContainer_"])';
const ROW = 'li[data-testid=commit-row-item]';
const HOME = '[data-testid=latest-commit-html]';
assert.deepStrictEqual(seen, [C + ' > span.f5', C + ' .extended-commit-description-container,' + ROW + ' .extended-commit-description-container,' + HOME]);
// 提交列表标题: 列表标题机制(复用检测), 受「翻译标题」开关控制
const listOpt = gh.options.find(o => o.id === 'commit-list-title');
assert.ok(listOpt && listOpt.title && listOpt.noReplace && listOpt.selector.cleanup, '提交列表标题走列表标题机制');
seen.length = 0;
listOpt.selector();
assert.deepStrictEqual(seen, [ROW + ' h4']);

// 提交列表标题: 译文放在标题容器末尾(徽章和「显示说明」按钮之后), 不挤占按钮所在的行
const placeOpt = gh.options.find(o => o.id === 'commit-list-title');
const appended = [];
const titleBox = { append: n => appended.push(n) };
const h4 = { textContent: 'Fix it', dataset: {}, closest: s => (s === '[data-listview-item-title-container]' ? titleBox : null), after() { throw new Error('不应插在 h4 后面'); } };
ctx.document.createElement = () => ({ dataset: {}, style: {}, append() {}, addEventListener() {} });
ctx.document.createTreeWalker = () => ({ nextNode: () => null });
ctx.getComputedStyle = () => ({ color: '' });
placeOpt.textSetter({ element: h4, translatorName: 'Bing', text: '修复', rawText: 'Fix it', rule: gh, option: placeOpt });
assert.strictEqual(appended.length, 1, '译文追加到标题容器末尾');

// Trending 页的仓库介绍
seen.length = 0;
ctx.document.querySelectorAll = sel => { seen.push(sel); return []; };
gh.options.find(o => o.id === 'trending').selector();
assert.deepStrictEqual(seen, ['article.Box-row > p.col-9']);

// 仓库首页: 只翻点开详情后的说明, 标题行和窄屏标题(同一 testid)不翻
const fakeEl = (home, inTitle) => ({ dataset: {}, children: [], matches: s => home && s === HOME, closest: s => (inTitle && s.includes('latest-commit]') ? {} : null) });
const homeEls = [fakeEl(true, true), fakeEl(true, false), fakeEl(false, false)];
ctx.document.querySelectorAll = () => homeEls;
const picked = gh.options.find(o => o.id === 'commit-body').selector();
assert.ok(picked.length === 2 && picked[0] === homeEls[1] && picked[1] === homeEls[2], '首页标题被排除, 详情说明与其他页面的说明保留');

// 原样保留: 缩进代码、命令、引用、对齐表格、尾注块、开头就是代码
const keep = [
    'Run the following:\n\n    npm install\n    npm run build',
    'Reproduce with:\n    $ git log --oneline\n    $ git show HEAD',
    'Usage example below\n$ glossa --help\n$ glossa build',
    'As the docs say:\n> first quoted line\n> second quoted line\nback to prose',
    'Results:\nname      before   after\nfoo       12ms     8ms',
    'Body text.\n\nReviewed-by: A <a@x>\nChange-Id: I123abc\nSee-also: abc123\nCc: C <c@x>\nLink: https://lore/x\nFixes #12\nCloses #13\nBREAKING-CHANGE: gone',
    'Rework config loading.\nBREAKING CHANGE: config.json is no longer read',
    '    code first\nprose',
];
for (const s of keep) assert.strictEqual(body(s), s, JSON.stringify(s));

// 续行里的年份/减号不当成列表项
assert.strictEqual(body('The bug was introduced back in\n2019. It is fixed now.'), 'The bug was introduced back in 2019. It is fixed now.');
assert.strictEqual(body('Padding was computed as width\n- padding, which was wrong.'), 'Padding was computed as width - padding, which was wrong.');
// 嵌套列表保留层级, 各自拼回整句
assert.strictEqual(body('Changes:\n- first\n  wrapped\n  - nested item\n    wrapped nested\n- second'), 'Changes:\n- first wrapped\n  - nested item wrapped nested\n- second');
// 中日韩文字之间不加空格
assert.strictEqual(body('コミットメッセージの\n続きの行です。'), 'コミットメッセージの続きの行です。');
console.log('github-commit: ALL PASSED');
