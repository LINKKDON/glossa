// 缓存按引擎区分; LLM 翻译还按模型区分
function cacheName(name) {
    const e = ENGINES[name];
    let tag = '';
    try { tag = e && e.cacheTag ? e.cacheTag() : ''; } catch (err) { /* 忽略 */ }
    return tag ? name + '#' + tag : name;
}

// rule: 当前网站规则; 网站单独指定了引擎(或关闭翻译)时优先使用
const isEngine = name => typeof name === 'string' && Object.prototype.hasOwnProperty.call(ENGINES, name);
const warnedEngines = new Set(); // 同一个不认识的引擎名只提示一次
function resolveEngineName(rule = null) {
    if (rule) {
        const site = Store.get(siteKey('translate_choice', rule), '');
        if (site === OFF_ENGINE || isEngine(site)) return site;
    }
    let choice = Store.get('translate_choice');
    if (choice !== OFF_ENGINE && !isEngine(choice)) {
        // 不认识的名字(如更新版本的脚本在其他标签页设置的): 本页临时用默认引擎, 不改写保存的选择
        if (choice && !warnedEngines.has(choice)) { warnedEngines.add(choice); console.warn(`[Glossa] 不认识的引擎「${choice}」，本页暂用「${DEFAULT_ENGINE}」`); }
        choice = DEFAULT_ENGINE;
    }
    return choice;
}

