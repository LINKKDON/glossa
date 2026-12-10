/* ============================ 站点规则 ============================ */
// 按顺序匹配, 取第一条命中且启用的规则; 更具体的规则必须放在通用规则之前

// 翻译位置: id 是存储设置用的稳定标识(不要改); name 是面板里的显示名
// 默认使用通用的读取/插入方式, extra 覆盖或追加字段
const opt = (id, name, selector, extra) => ({ id, name, selector, textGetter: baseTextGetter, textSetter: baseTextSetter, ...extra });
// 标题: 译文紧跟原文, 不做替换(多为链接, 替换后点击无法跳转), 受「翻译标题」开关控制
const TITLE = { compact: true, noReplace: true, title: true };
// 列表/侧栏里的标题: 专门的读取与插入方式; place(元素, 译文) 决定译文插在哪, 「翻译中」动画也放在同一位置(标题下方)
const listTitleOpt = (id, name, selector, place) => opt(id, name, selector, { textGetter: listTitleText, textSetter: listTitleSetter(place), pendingPlace: place, noReplace: true, title: true });

