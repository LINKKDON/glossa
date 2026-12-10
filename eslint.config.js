'use strict';
// ESLint 配置(ESLint 9 扁平配置)
// src/ 下的文件拼接后共用一个作用域, 单独检查会把其他文件定义的名字都报成未定义,
// 所以检查拼接结果 dist/glossa.user.js; 报错的行号可在 dist 里找到, 再回 src/ 修改
const js = require('@eslint/js');
const globals = require('globals');

const userscriptGlobals = Object.fromEntries([
    'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_registerMenuCommand', 'GM_addValueChangeListener', 'GM_xmlhttpRequest', 'GM_info',
    '__TEST__', // 测试时由 vm 上下文提供: 只加载定义, 不启动
].map(k => [k, 'readonly']));

module.exports = [
    { ignores: ['node_modules/**', 'src/**'] },
    js.configs.recommended,
    {
        rules: {
            'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
            // 用户脚本由 Tampermonkey 包在函数里运行, 与浏览器内置全局(Cache、Translator 等)同名不会冲突
            'no-redeclare': ['error', { builtinGlobals: false }],
            'no-empty': ['error', { allowEmptyCatch: true }],
            eqeqeq: ['error', 'always', { null: 'ignore' }],
            'no-var': 'error',
            'prefer-const': ['error', { destructuring: 'all' }],
        },
    },
    {
        files: ['dist/glossa.user.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser, ...userscriptGlobals } },
    },
    {
        files: ['scripts/**/*.js', 'test/**/*.js', 'eslint.config.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node },
    },
];
