const ruleEnabled = rule => Store.on(Store.key.rule(rule));
const optionEnabled = (rule, option) => Store.on(Store.key.opt(rule, option));
// 翻译位置是否生效: 开关开启, 标题类位置还要求「翻译标题」开启
const optionActive = (rule, option) => optionEnabled(rule, option) && !(option.title && !siteSetting('translate_title', rule));
const GetActiveRule = () => rules.find(item => item.matcher.test(document.location.href) && ruleEnabled(item)) || null;

