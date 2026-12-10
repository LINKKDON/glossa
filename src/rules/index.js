// 规则: id 是存储设置用的稳定标识(不要改); site 对应 SITES; label 是同一网站有多条规则时面板里的显示名
// name 用于日志; 面板显示名请改 label
// 各网站的规则在 rules/sites/*.js 里用 rules.push 注册, 构建时按 scripts/build.js 里的顺序拼接
const rules = [];

