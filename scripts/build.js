#!/usr/bin/env node
// 构建: 把 src/ 下的文件按 FILES 的顺序拼接成 dist/glossa.user.js(不依赖第三方包)
//   node scripts/build.js           生成 dist/glossa.user.js
//   node scripts/build.js --check   只检查 dist 是否与 src 一致, 不一致时退出码为 1
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist', 'glossa.user.js');

// 拼接顺序就是运行顺序, 所有文件在同一个作用域里运行(没有 import/export):
// - 函数声明不受顺序限制; 加载时就要用到的 const/let 必须定义在更靠前的文件里
// - engines/*.js 的顺序就是引擎注册顺序(面板下拉框里的顺序)
// - rules/sites/*.js 的顺序就是规则匹配顺序(取第一条命中且启用的规则)
const FILES = [
    'meta.js',
    'core/config.js', 'core/store.js', 'core/net.js', 'core/text.js', 'core/lang.js', 'core/encoding.js', 'core/cache.js',
    'engines/define.js', 'engines/llm-common.js', 'engines/registry.js', 'engines/bing.js', 'engines/google.js', 'engines/youdao.js', 'engines/caiyun.js', 'engines/llm.js', 'engines/resolve.js',
    'core/translator.js',
    'dom/base.js',
    'core/sites.js',
    'dom/setters.js',
    'rules/helpers.js',
    'dom/paragraph.js', 'dom/list-title.js',
    'rules/index.js',
    'rules/sites/x.js', 'rules/sites/youtube.js', 'rules/sites/facebook.js', 'rules/sites/reddit.js', 'rules/sites/5ch.js', 'rules/sites/discord.js', 'rules/sites/telegram.js', 'rules/sites/quora.js', 'rules/sites/tiktok.js', 'rules/sites/instagram.js', 'rules/sites/threads.js', 'rules/sites/github.js', 'rules/sites/bsky.js', 'rules/sites/hn.js', 'rules/sites/twitch.js', 'rules/sites/steam.js', 'rules/sites/nexusmods.js',
    'rules/state.js',
    'dom/lazy.js', 'dom/pending.js', 'dom/scanner.js',
    'ui/menus.js', 'ui/dom.js', 'ui/panel.js', 'ui/ball.js', 'ui/settings.js',
    'main.js',
];

function listSrc(dir, base = '') {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = base ? base + '/' + ent.name : ent.name;
        if (ent.isDirectory()) out.push(...listSrc(path.join(dir, ent.name), rel));
        else if (ent.name.endsWith('.js')) out.push(rel);
    }
    return out;
}

// 去掉开头的注释和空白: 用来确认 'use strict' 仍是整个脚本的第一条语句(前面多出任何语句, 整个脚本都会悄悄变回非严格模式)
const stripLeadingComments = s => s.replace(/^(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '');
// 第 0 列的顶层函数声明: 所有文件共用一个作用域, 同名函数不会报错, 后面的会悄悄覆盖前面的
const TOP_FUNCTION = /^(?:async\s+)?function\s*\*?\s*([\w$]+)/gm;

function build() {
    const listed = new Set(FILES);
    if (listed.size !== FILES.length) throw new Error('FILES 里有重复的文件');
    const missing = listSrc(SRC).filter(f => !listed.has(f));
    if (missing.length) throw new Error('src/ 下有未加入 FILES 的文件: ' + missing.join(', '));
    const fnOwner = new Map();
    const parts = FILES.map(name => {
        const file = path.join(SRC, name);
        if (!fs.existsSync(file)) throw new Error(`FILES 里列出的 src/${name} 不存在`);
        const code = fs.readFileSync(file, 'utf8');
        if (code.charCodeAt(0) === 0xFEFF) throw new Error(`src/${name}: 请去掉 UTF-8 BOM(保存为不带 BOM 的 UTF-8)`);
        if (code.includes('\r')) throw new Error(`src/${name}: 请使用 LF 换行`);
        if (!code.endsWith('\n')) throw new Error(`src/${name}: 文件末尾缺少换行`);
        // 单个文件先按严格模式编译一次(发布后整个脚本都是严格模式), 语法错误能直接定位到源文件; 前缀写在同一行, 行号不变
        try { new vm.Script("'use strict';" + code, { filename: 'src/' + name }); } catch (err) { err.message = `src/${name}: ${err.message}`; throw err; }
        for (const m of code.matchAll(TOP_FUNCTION)) {
            const prev = fnOwner.get(m[1]);
            if (prev) throw new Error(`顶层函数 ${m[1]} 重复定义: src/${prev} 和 src/${name}`);
            fnOwner.set(m[1], name);
        }
        return code;
    });
    const out = parts.join('');
    if (!stripLeadingComments(out).startsWith("'use strict';")) {
        throw new Error("'use strict'; 必须是整个脚本的第一条语句: src/meta.js 只能写注释, 'use strict'; 位于 src/core/config.js 开头");
    }
    new vm.Script(out, { filename: 'dist/glossa.user.js' }); // 整体再编译一次
    return out;
}

module.exports = { build, FILES, OUT };

if (require.main === module) {
    const out = build();
    if (process.argv.includes('--check')) {
        const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
        if (cur !== out) { console.error('dist/glossa.user.js 与 src/ 不一致, 请运行 node scripts/build.js'); process.exit(1); }
        console.log('dist/glossa.user.js 与 src/ 一致');
    } else {
        fs.mkdirSync(path.dirname(OUT), { recursive: true });
        fs.writeFileSync(OUT, out, 'utf8');
        console.log(`已生成 dist/glossa.user.js (${FILES.length} 个文件, ${out.split('\n').length - 1} 行)`);
    }
}
