
'use strict';

/* ============================ 基础设置 ============================ */

const OFF_ENGINE = '关闭翻译';
const DEFAULT_ENGINE = '必应翻译';
const IS_TOP = (() => { try { return window.top === window; } catch (e) { return false; } })();

// site: 可按网站单独设置; option_enable: 还可按单个翻译位置设置(优先级: 翻译位置 > 网站 > 全局)
const BASE_OPTIONS = {
    enable_pass_lang: { declare: '不翻译中文(简体)', default_value: true, site: true },
    enable_pass_lang_cht: { declare: '不翻译中文(繁体)', default_value: true, site: true },
    remove_url: { declare: '自动过滤url', default_value: true, site: true },
    show_info: { declare: '显示翻译源', default_value: true, option_enable: true, site: true },
    fullscrenn_hidden: { declare: '全屏时不显示', default_value: true },
    replace_translate: { declare: '替换式翻译', default_value: false, option_enable: true, site: true },
    compress_storage: { declare: '压缩缓存', default_value: false },
    auto_switch: { declare: '失败时自动切换引擎', default_value: true },
    lazy_translate: { declare: '只翻译滚动到附近的内容', default_value: true, site: true },
    translate_title: { declare: '翻译标题(视频/帖子/模组标题及列表)', default_value: true, site: true },
};
// 旧版本可能把开关存成字符串 'true'/'false'
const normBool = v => (v === 'true' ? true : v === 'false' ? false : v);

