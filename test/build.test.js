// 发布文件必须与 src/ 的构建结果一致(改了 src/ 忘记构建时失败)
const fs = require('fs');
const assert = require('assert');
const { build, OUT } = require('../scripts/build.js');

const cur = fs.readFileSync(OUT, 'utf8');
const out = build();
if (cur !== out) {
    // 只报告第一处不同的行号(两份都是约 170 KB 的文本, 整体打印会刷屏)
    const a = cur.split('\n'), b = out.split('\n');
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    assert.fail(`dist/glossa.user.js 与 src/ 不一致(从第 ${i + 1} 行开始), 请运行 node scripts/build.js`);
}
console.log('BUILD TEST PASSED');
