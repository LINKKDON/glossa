/* ============================ 设置存储 ============================ */
// 所有设置的读写都经过 Store: 默认值、键名格式和设置迁移只在这里定义
// 键名格式:
//   全局设置       <键名>                          如 translate_choice、show_info、ai_model
//   网站设置       site:<网站id>:<键名>            如 site:steam:translate_choice
//   规则开关       rule:<规则id>:enabled           如 rule:yt-desktop:enabled
//   翻译位置开关   opt:<规则id>.<位置id>:enabled   如 opt:steam-store.about:enabled
//   翻译位置设置   opt:<规则id>.<位置id>:<键名>    如 opt:steam-store.about:show_info
// 网站/规则/翻译位置的 id 见 SITES 和 rules; 改显示名不影响已保存的设置
const DEFAULTS = {
    translate_choice: DEFAULT_ENGINE,
    show_translate_ball: true,
    position_top: '9px',
    position_right: '9px',
    position_dock: '',
    ...Object.fromEntries(Object.entries(BASE_OPTIONS).map(([key, def]) => [key, def.default_value])),
};
const hasValue = v => v !== null && v !== undefined;
const Store = {
    // 未传默认值时取 DEFAULTS, 都没有时返回 null
    get(key, def) { return GM_getValue(key, def !== undefined ? def : Object.prototype.hasOwnProperty.call(DEFAULTS, key) ? DEFAULTS[key] : null); },
    has(key) { return hasValue(GM_getValue(key, null)); },
    // 开关类设置: 未设置视为开启(按真值判断)
    on(key) { return !!GM_getValue(key, true); },
    set(key, value) { GM_setValue(key, value); },
    del(key) { try { GM_deleteValue(key); } catch (e) { /* 忽略 */ } },
    // 文本类设置: 空值直接删除(回到默认)
    put(key, value) { if (value) this.set(key, value); else this.del(key); },
    canListen: typeof GM_addValueChangeListener === 'function',
    listen(key, fn) { if (this.canListen) GM_addValueChangeListener(key, fn); },
    key: {
        site: (site, key) => `site:${site}:${key}`,
        rule: rule => `rule:${rule.id}:enabled`,
        opt: (rule, option, key = 'enabled') => `opt:${rule.id}.${option.id}:${key}`,
    },
};

// 设置迁移: settings_schema 记录已完成的版本, 每个版本只执行一次; 中途出错时不记录版本, 下次启动重试
// 以后修改键名时提高 SETTINGS_SCHEMA, 并在这里按版本加一步: 只把旧键的值复制到还没有值的新键(不覆盖、不丢失), 重复执行没有副作用
const SETTINGS_SCHEMA = 2;
function migrateSettings() {
    const from = Number(Store.get('settings_schema', 0)) || 0;
    if (from >= SETTINGS_SCHEMA) return false;
    if (from < 2) aiMigrate(); // 1.3.0: LLM 的「思考程度/思考参数写法」改为「提供商选项」
    Store.set('settings_schema', SETTINGS_SCHEMA);
    return true;
}

// 全局开关的当前值; 设置变化时由 loadCfg 重新读取
const CFG = {};
function loadCfg() { for (const key of Object.keys(BASE_OPTIONS)) CFG[key] = normBool(Store.get(key)); }
loadCfg();

const enc = encodeURIComponent;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const getStorage = () => { try { return window.sessionStorage; } catch (e) { return null; } };

