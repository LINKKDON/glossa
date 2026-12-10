// 网站: 同一网站的多条规则共用一份「本站设置」(如 YouTube 视频页/短视频/社区/直播聊天)
// 键是存储设置用的稳定 id(不要改); label 是面板里的显示名
const SITES = {
    x: { label: 'X / Twitter' },
    youtube: { label: 'YouTube' },
    facebook: { label: 'Facebook' },
    reddit: { label: 'Reddit' },
    '5ch': { label: '5ch' },
    discord: { label: 'Discord' },
    telegram: { label: 'Telegram' },
    quora: { label: 'Quora' },
    tiktok: { label: 'TikTok' },
    instagram: { label: 'Instagram' },
    threads: { label: 'Threads' },
    github: { label: 'GitHub' },
    bsky: { label: 'Bluesky' },
    hn: { label: 'Hacker News' },
    twitch: { label: 'Twitch' },
    steam: { label: 'Steam' },
    nexusmods: { label: 'Nexus Mods' },
};
function siteOf(rule) { return rule ? rule.site : ''; }
function siteKey(key, rule) { return Store.key.site(siteOf(rule), key); }
function siteLabel(rule) { const s = SITES[siteOf(rule)]; return s ? s.label : siteOf(rule); }
function ruleLabel(rule) { return rule.label || rule.name; }

// 设置的三级覆盖: 翻译位置 > 网站 > 全局; 未单独设置时取上一级
function siteSetting(key, rule) {
    if (rule) {
        const v = Store.get(siteKey(key, rule), null);
        if (hasValue(v)) return normBool(v);
    }
    return CFG[key];
}

function optionSetting(key, rule, option) {
    const v = Store.get(Store.key.opt(rule, option, key), null);
    return hasValue(v) ? normBool(v) : siteSetting(key, rule);
}

