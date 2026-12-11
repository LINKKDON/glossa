// ==UserScript==
// @name         Glossa
// @namespace    https://github.com/LINKKDON/glossa
// @version      1.3.1
// @description  逐段翻译社交网站、社区和游戏站上的外文内容，淡色译文紧跟在原文下方；直接请求翻译服务，不经过中间服务器，也可接入自己的大语言模型（OpenAI 兼容接口）。
// @author       LINKKDON
// @license      MIT
// @homepageURL  https://github.com/LINKKDON/glossa
// @supportURL   https://github.com/LINKKDON/glossa/issues
// @updateURL    https://raw.githubusercontent.com/LINKKDON/glossa/main/dist/glossa.user.js
// @downloadURL  https://raw.githubusercontent.com/LINKKDON/glossa/main/dist/glossa.user.js
// @match        *://*.twitter.com/*
// @match        *://*.x.com/*
// @match        *://*.youtube.com/*
// @match        *://*.facebook.com/*
// @match        *://*.reddit.com/*
// @match        *://*.5ch.net/*
// @match        *://*.5ch.io/*
// @match        *://*.discord.com/*
// @match        *://*.telegram.org/*
// @match        *://*.quora.com/*
// @match        *://*.tiktok.com/*
// @match        *://*.instagram.com/*
// @match        *://*.threads.net/*
// @match        *://*.threads.com/*
// @match        *://*.github.com/*
// @match        *://*.bsky.app/*
// @match        *://news.ycombinator.com/*
// @match        *://www.twitch.tv/*
// @match        *://m.twitch.tv/*
// @match        *://store.steampowered.com/*
// @match        *://steamcommunity.com/*
// @match        *://*.nexusmods.com/*
// @connect      www.bing.com
// @connect      cn.bing.com
// @connect      translate.googleapis.com
// @connect      clients5.google.com
// @connect      m.youdao.com
// @connect      api.interpreter.caiyunai.com
// @connect      *
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_addValueChangeListener
// @require      https://cdn.jsdelivr.net/gh/Tampermonkey/utils@3b32b826e84ccc99a0a3e3d8d6e5ce0fa9834f23/requires/gh_2215_make_GM_xhr_more_parallel_again.js#sha256=aa8ec899cd6383602bc80a4a1120f3111fc03bdda5e79c35747efec6cc6bc762
// @run-at       document-body
// ==/UserScript==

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

/* ============================ 网络请求 ============================ */

class TranslateError extends Error {
    constructor(message, { fatal = false, status = 0 } = {}) {
        super(message);
        this.fatal = fatal;
        this.status = status;
    }
}

const HTTP_HINT = { 400: '请求无效', 401: '认证失败', 403: '访问被拒绝', 404: '地址不存在', 429: '请求过于频繁', 456: '额度已用完' };

function request(details) {
    return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
            timeout: 15000,
            ...details,
            onload: res => {
                if (res.status >= 200 && res.status < 300) return resolve(res);
                const hint = HTTP_HINT[res.status] ? `（${HTTP_HINT[res.status]}）` : '';
                const err = new TranslateError(`HTTP ${res.status}${hint}`, { status: res.status }); // 是否致命由引擎决定(见 markFatalForKeyed)
                try { err.body = typeof res.responseText === 'string' ? res.responseText.slice(0, 4000) : ''; } catch (e) { /* 忽略 */ }
                try { const m = /^retry-after:\s*(\d+)/im.exec(res.responseHeaders || ''); if (m) err.retryAfter = Number(m[1]); } catch (e) { /* 忽略 */ }
                reject(err);
            },
            onerror: () => reject(new TranslateError('网络错误')),
            ontimeout: () => reject(new TranslateError('请求超时')),
            onabort: () => reject(new TranslateError('请求被中止')),
        });
    });
}

function parseJSON(text, label) {
    try { return JSON.parse(text); } catch (e) { throw new TranslateError(`${label}返回内容无法解析`); }
}

// shouldContinue: 返回 false 时立即放弃剩余重试(例如其他批次已切换引擎)
async function withRetry(task, times = 3, baseDelay = 600, shouldContinue = null) {
    let lastErr;
    for (let i = 0; i < times; i++) {
        try {
            return await task();
        } catch (err) {
            lastErr = err;
            if (err && (err.fatal || err.rateLimited)) break; // 限流由 Translator.run 统一退避, 不在这里快速重试
            if (shouldContinue && !shouldContinue()) break;
            if (i < times - 1) {
                await sleep(baseDelay * 2 ** i + Math.random() * 300);
                if (shouldContinue && !shouldContinue()) break;
            }
        }
    }
    throw lastErr;
}

/* ============================ 文本工具 ============================ */

const URL_RE = /(https?|ftp|file):\/\/[-A-Za-z0-9+&@#/%?=~_|!:,.;]+[-A-Za-z0-9+&@#/%=~_|]/g;
function urlFilter(text) { return text.replace(URL_RE, ''); }

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
function decodeEntities(str) {
    return String(str).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+)[;；]/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            try { return String.fromCodePoint(code); } catch (err) { return m; }
        }
        const v = NAMED_ENTITIES[e.toLowerCase()];
        return v === undefined ? m : v;
    });
}

function htmlToText(html) {
    return decodeEntities(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim();
}

function lastMatchIndex(str, re) {
    let idx = -1;
    for (const m of str.matchAll(re)) idx = m.index;
    return idx;
}

// 长文本按 换行 > 句末标点 > 空白/逗号 的优先级切分; 各段直接拼接即为原文
function splitText(text, max) {
    if (text.length <= max) return [text];
    const parts = [];
    let rest = text;
    while (rest.length > max) {
        const win = rest.slice(0, max);
        const minCut = Math.floor(max * 0.3);
        let cut = win.lastIndexOf('\n');
        if (cut < minCut) cut = lastMatchIndex(win, /[.!?。！？;；]/g);
        if (cut < minCut) cut = lastMatchIndex(win, /[\s,，、]/g);
        if (cut < minCut) {
            cut = max - 1;
            if (/[\uD800-\uDBFF]/.test(rest[cut])) cut--;
        }
        parts.push(rest.slice(0, cut + 1));
        rest = rest.slice(cut + 1);
    }
    if (rest) parts.push(rest);
    return parts;
}

function joinChunks(chunks, results) {
    return results.map((r, i) => (chunks[i].endsWith('\n') && !String(r).endsWith('\n') ? r + '\n' : r)).join('').trim();
}

/* ============================ 语言检测(本地, 不再发送给第三方) ============================ */

const RE_HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const RE_KANA = /[\u3040-\u30ff\u31f0-\u31ff]/g;
const RE_HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g;
const RE_LETTER = /\p{L}/gu;
const TRAD_CHARS = new Set('這個們來時會說對還發經過問題關開點學國實現樣變話應麼將當從進動電給買聽體與無頭見長門車書東區義愛號灣藝歡錢產萬業處邊認識讓請謝氣歲員場報機導讀寫為網頁圖聯統麗陽陰際隊雙雜難靈須顯風飛飯館馬驗魚鳥麥黃齊龍龜歷屬');
const SIMP_CHARS = new Set('这个们来时会说对还发经过问题关开点学国实现样变话应么将当从进动电给买听体与无头见长门车书东区义爱号湾艺欢钱产万业处边认识让请谢气岁员场报机导读写为网页图联统丽阳阴际队双杂难灵须显风飞饭馆马验鱼鸟麦黄齐龙龟历属');
const countOf = (str, re) => (str.match(re) || []).length;
const RE_LATIN = /\p{Script=Latin}/gu;
const RE_LATIN_WORD = /\p{Script=Latin}+/gu;
const RE_HAN_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

function detectLang(text) {
    const s = String(text || '');
    const letters = countOf(s, RE_LETTER);
    if (!letters) return 'none';
    // 拉丁字母按「单词」计数: 中文里夹带的代码、命令、产品名(如 TypeScript、npm install、config.yaml)
    // 一个单词就是十几个字母, 按字母算会把整段中文判成外文(GitHub 上尤其常见)
    const words = countOf(s, RE_LATIN_WORD);
    const units = letters - countOf(s, RE_LATIN) + words * 1.5;
    if (countOf(s, RE_KANA) / units > 0.05) return 'ja';
    if (countOf(s, RE_HANGUL) / units > 0.3) return 'ko';
    const han = countOf(s, RE_HAN);
    // 汉字很少、连成一段, 且英文单词较多时, 多半是英文句子里夹的人名/地名(如 visiting 北京大学), 要求更高比例;
    // 「fix: 修复 bug」「求 PR」这类短句英文单词少, 仍按中文处理
    const threshold = han < 6 && words > 3 && countOf(s, RE_HAN_RUN) < 2 ? 0.5 : 0.35;
    if (han && han / units >= threshold) {
        let trad = 0, simp = 0;
        for (const ch of s) {
            if (TRAD_CHARS.has(ch)) trad++;
            else if (SIMP_CHARS.has(ch)) simp++;
        }
        return trad > simp ? 'zh-tw' : 'zh';
    }
    return 'other';
}

function shouldSkip(text, rule = null) {
    const lang = detectLang(text);
    if (lang === 'none') return true;
    if (lang === 'zh') return siteSetting('enable_pass_lang', rule);
    if (lang === 'zh-tw') return siteSetting('enable_pass_lang_cht', rule);
    return false;
}

/* ============================ 编码工具(替代 CryptoJS / js-base64 / LZString) ============================ */

function bytesToB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function randomHex(len) {
    const bytes = new Uint8Array(Math.ceil(len / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').slice(0, len);
}
async function deflateToB64(str) {
    const stream = new Blob([str]).stream().pipeThrough(new CompressionStream('deflate'));
    return bytesToB64(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function inflateFromB64(b64) {
    const stream = new Blob([b64ToBytes(b64)]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Response(stream).text();
}
function caiyunDecode(str) {
    const rot13 = String(str).replace(/[A-Za-z]/g, c => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
    });
    let b64 = rot13.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return new TextDecoder().decode(b64ToBytes(b64));
}

/* ============================ 翻译缓存(LRU, 延迟写入, 配额溢出自动淘汰) ============================ */

const Cache = {
    KEY: 'glossa-cache',
    MAX_ENTRIES: 3000,
    map: new Map(),
    timer: null,
    async init() {
        const ss = getStorage();
        if (!ss) return;
        try {
            const raw = ss.getItem(this.KEY);
            if (raw) {
                const json = raw.startsWith('z:') ? await inflateFromB64(raw.slice(2)) : raw;
                for (const [k, v] of JSON.parse(json)) if (!this.map.has(k)) this.map.set(k, v);
            }
        } catch (err) {
            // 解压失败(无 DecompressionStream)或数据损坏: 直接丢弃, 避免每次加载都重复失败
            console.warn('[Glossa] 读取缓存失败，已丢弃', err);
            try { ss.removeItem(this.KEY); } catch (e) { /* ignore */ }
        }
    },
    key(engine, text) { return engine + '\u0001' + text; },
    get(key) {
        if (!this.map.has(key)) return null;
        const value = this.map.get(key);
        this.map.delete(key);
        this.map.set(key, value);
        return value;
    },
    set(key, value) {
        this.map.delete(key);
        this.map.set(key, value);
        while (this.map.size > this.MAX_ENTRIES) this.map.delete(this.map.keys().next().value);
        this.persistSoon();
    },
    clear() {
        this.map.clear();
        const ss = getStorage();
        try { if (ss) ss.removeItem(this.KEY); } catch (e) { /* ignore */ }
    },
    persistSoon() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.persist(); }, 1500);
    },
    async persist() {
        const ss = getStorage();
        if (!ss) return;
        let entries = [...this.map];
        while (entries.length) {
            try {
                let data = JSON.stringify(entries);
                if (CFG.compress_storage && typeof CompressionStream === 'function') data = 'z:' + await deflateToB64(data);
                ss.setItem(this.KEY, data);
                return;
            } catch (err) {
                entries = entries.slice(Math.ceil(entries.length / 2)); // 超出配额: 丢弃较旧的一半
            }
        }
    },
};

/* ============================ 翻译引擎 ============================ */
// 每个引擎: translate(text) -> Promise<string>; 支持批量的引擎另有 translateBatch(texts) -> Promise<string[]>
// maxChars: 单段最大长度(超长自动切分); batchSize / batchChars: 批量请求的条数与总字数上限

function defineEngine(engine) {
    if (!engine.translate && engine.translateBatch) engine.translate = text => engine.translateBatch([text]).then(list => list[0]);
    return engine;
}

function formBody(obj) { return new URLSearchParams(obj).toString(); }

/* ---------- LLM 翻译(OpenAI 兼容的 Chat Completions 接口) ---------- */
const AI_ENGINE = 'AI翻译';
// 提供商选项: 用户填写的 JSON, 原样合并进请求体(思考开关、温度等)。各家写法不一样, 面板里给出常用模板;
// 翻译用不着深度推理, 模板都是关闭思考, 最快也最省
const AI_TEMPLATES = [
    { id: 'openai', name: 'OpenAI', opts: { reasoning_effort: 'minimal' } },
    { id: 'gemini', name: 'Gemini', opts: { reasoning_effort: 'none' } },
    { id: 'thinking', name: 'Claude / DeepSeek / GLM / 豆包', opts: { thinking: { type: 'disabled' } } },
    { id: 'qwen', name: 'Qwen3', opts: { enable_thinking: false } },
    { id: 'openrouter', name: 'OpenRouter', opts: { reasoning: { enabled: false } } },
    { id: 'vllm', name: 'vLLM / SGLang', opts: { chat_template_kwargs: { enable_thinking: false } } },
];
const AI_RESERVED = ['model', 'messages', 'stream']; // 由脚本控制, 选项里不能改
// 推理专用版本: 思考关不掉, 只能换模型
const AI_FORCED_THINK = /reasoner|(^|[-_/:])r1([-_:.]|$)|thinking|qwq/i;
// 默认不思考的模型(DeepSeek V3、Claude、GPT-4 系列等): 选项里没写思考字段时也按不思考处理
const AI_LEAN_MODEL = /deepseek-(chat|v3)|claude|haiku|sonnet|opus|gpt-4|gpt-3\.5/i;
const AI_JSON_FAILS = 2; // 同一模型连续这么多次没按 JSON 格式返回(不算拒绝翻译), 以后改为逐条直接发原文
// 模型列表里明显不是对话模型的(向量、语音、绘图等)不显示
const AI_NON_CHAT = /embed|whisper|tts|dall-?e|moderation|transcri|rerank|realtime|speech|sora|audio|imagen|gpt-image/i;
const AI_PROMPT = '你是专业的翻译引擎。把用户发来的内容翻译成简体中文。只输出译文，不要解释，不要加引号或前缀；保留原文的换行、URL、@用户名、#话题、代码、表情符号和数字；没有通用中文译名的专有名词（人名、游戏名、模组名、品牌）保留原文；原文已经是中文时原样输出。';
// 批量: 格式说明放在固定的 system 里, 用户消息只放内容; 前缀不变, 更容易命中接口的提示词缓存(DeepSeek 等会自动缓存)
const AI_BATCH_PROMPT = AI_PROMPT + '用户发来的是一个 JSON 字符串数组：逐项翻译，输出同样顺序、同样项数的 JSON 字符串数组，不要输出其他任何内容。';

// 接口地址: 可以填根地址、/v1 或完整的 /chat/completions; 只填域名时补 /v1
function aiBase(raw) {
    let s = String(raw || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/+$/, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try {
        const u = new URL(s);
        return u.pathname === '/' || u.pathname === '' ? u.origin + '/v1' : u.origin + u.pathname.replace(/\/+$/, '');
    } catch (e) { return ''; }
}
// 解析提供商选项: 空白返回 { opts: null }; 不是 JSON 对象或包含保留字段时返回 { error }
function aiParseOpts(text) {
    const s = String(text || '').trim();
    if (!s) return { opts: null };
    let v;
    try { v = JSON.parse(s); } catch (e) { return { error: 'JSON 格式有误：' + e.message }; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: '需要是 JSON 对象，如 {"thinking": {"type": "disabled"}}' };
    const bad = AI_RESERVED.filter(k => k in v);
    if (bad.length) return { error: `不能设置 ${bad.join('、')}，这些由脚本控制` };
    return { opts: Object.keys(v).length ? v : null };
}
const aiFmtOpts = o => JSON.stringify(o, null, 2);
function aiCfg() {
    return {
        base: aiBase(Store.get('ai_base', '')),
        key: String(Store.get('apikey:ai', '') || '').trim(),
        model: String(Store.get('ai_model', '') || '').trim(),
        opts: aiParseOpts(Store.get('ai_opts', '')).opts || null,
    };
}
// 每个模型的能力记录: { effort: 模型列表标明能否思考, src: 'meta', rejected: [接口拒绝过的提供商选项], noCap: 接口不认输出长度上限,
//   jsonFails: 连续几次没按 JSON 格式返回, noJson: 格式多次不对, 以后不再按 JSON 数组发送 }
let aiCapsMemo = null; // ai_caps 可能有几百个模型: 内存里留一份, 免得每次请求都深拷贝; 其他标签页修改时由 Settings 清掉
const aiCapsAll = () => { if (!aiCapsMemo) { const v = Store.get('ai_caps', null); aiCapsMemo = v && typeof v === 'object' ? v : {}; } return aiCapsMemo; };
const aiCaps = model => aiCapsAll()[model] || {};
function setAiCaps(model, patch) {
    const all = aiCapsAll();
    all[model] = { ...(all[model] || {}), ...patch };
    Store.set('ai_caps', all);
}
function aiHeaders(key) {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    return headers;
}
// 把接口返回的错误原因(OpenAI 格式 { error: { message } })附在报错后面, 方便排查
function aiError(err) {
    if (err && err.body && !err.aiDetail) {
        err.aiDetail = true;
        try {
            const j = JSON.parse(err.body);
            const m = (j && j.error && (j.error.message || (typeof j.error === 'string' && j.error))) || (j && j.message);
            if (typeof m === 'string' && m.trim()) err.message += '：' + m.trim().slice(0, 120);
        } catch (e) { /* 非 JSON */ }
    }
    return err;
}

// 按接口地址和模型名推荐模板(面板里标出「推荐」, 旧版设置迁移时也用它); 认不出时返回 ''
function aiSuggest(base, model) {
    let host = '';
    try { host = new URL(base).hostname.toLowerCase(); } catch (e) { /* 地址无效 */ }
    const m = String(model || '').toLowerCase();
    if (/(^|\.)openrouter\.ai$/.test(host)) return 'openrouter';
    if (/dashscope/.test(host) || /qwen3/.test(m)) return 'qwen';
    if (/gemini/.test(m)) return 'gemini';
    if (/(^|\.)(anthropic\.com|deepseek\.com|bigmodel\.cn|z\.ai|volces\.com)$/.test(host) || /claude|haiku|sonnet|opus|deepseek|glm-|doubao/.test(m)) return 'thinking';
    if (/(^|\/)(o\d|gpt-5)/.test(m)) return 'openai';
    return '';
}
// 选项里有没有写思考相关的字段(set), 以及是否明确关闭了思考(off)
function aiThinkOpts(o) {
    if (!o) return { set: false, off: false };
    const t = o.thinking, r = o.reasoning, k = o.chat_template_kwargs;
    const set = ['reasoning_effort', 'thinking', 'enable_thinking', 'reasoning', 'thinking_budget'].some(f => f in o) || !!(k && 'enable_thinking' in k);
    const off = ['none', 'minimal'].includes(o.reasoning_effort) || !!(t && t.type === 'disabled') || o.enable_thinking === false
        || !!(r && (r.enabled === false || r.effort === 'none')) || !!(k && k.enable_thinking === false);
    return { set, off };
}
// 按不思考处理(设置输出上限): 模型列表标明不支持思考, 或选项关闭了思考, 或没写思考字段而模型默认不思考; 推理专用模型除外
function aiLean(model, opts) {
    if (AI_FORCED_THINK.test(model || '')) return false;
    const t = aiThinkOpts(opts), caps = aiCaps(model);
    return (caps.src === 'meta' && caps.effort === false) || t.off || (!t.set && AI_LEAN_MODEL.test(model || ''));
}
// 实际要发送的选项: 这个模型的接口拒绝过的(400 后不带选项重发成功)不再发送; 改了选项或换了模型会重新尝试
function aiSendOpts(cfg) {
    if (!cfg.opts) return null;
    return (aiCaps(cfg.model).rejected || []).includes(aiSig(cfg.opts)) ? null : cfg.opts;
}
// 选项的文字形式(显示给用户, 也用作「被拒绝」记录的键): { thinking: { type: 'disabled' } } -> thinking.type=disabled
function aiSig(v) {
    const out = [];
    const walk = (o, p) => {
        for (const [k, val] of Object.entries(o)) {
            if (val && typeof val === 'object') walk(val, p + k + '.');
            else out.push(`${p}${k}=${val}`);
        }
    };
    walk(v || {}, '');
    return out.join(', ');
}
// 控制面板里「提供商选项」下方的说明
function aiOptsInfo(cfg) {
    let s = !cfg.opts ? '不发送额外参数' : aiSendOpts(cfg) ? '将合并进请求：' + aiSig(cfg.opts) : '该模型的接口不接受这些选项（HTTP 400），目前不会发送；修改选项后会重新尝试';
    if (AI_FORCED_THINK.test(cfg.model || '')) s += '。注意：这是推理专用模型，思考关不掉，追求速度可换非思考版本（如 deepseek-chat）';
    return s;
}
// 1.2 的「思考参数写法」里明确选过的写法对应的模板; 不发送(off)、精简(lean)、Anthropic 官方(claude)不需要额外参数
const AI_STYLE_TPL = { vllm: 'vllm', qwen: 'qwen', thinking: 'thinking', openrouter: 'openrouter' };
// 1.2 及之前的「思考程度/思考参数写法」: 选了关闭思考时换成对应的选项, 然后删掉旧设置
// 明确选过写法的按写法换, 只有「自动判断」才按接口地址和模型名推荐
function aiMigrate() {
    if (!Store.has('ai_effort') && !Store.has('ai_style')) return;
    const effort = Store.get('ai_effort', '');
    const style = String(Store.get('ai_style', '') || 'auto');
    if (!Store.has('ai_opts') && (effort === 'none' || effort === 'minimal')) {
        const tpl = id => (AI_TEMPLATES.find(x => x.id === id) || {}).opts || null;
        const opts = style === 'auto' ? tpl(aiSuggest(aiBase(Store.get('ai_base', '')), Store.get('ai_model', '')))
            : style === 'openai' ? { reasoning_effort: effort }
                : Object.prototype.hasOwnProperty.call(AI_STYLE_TPL, style) ? tpl(AI_STYLE_TPL[style]) : null;
        if (opts) Store.set('ai_opts', aiFmtOpts(opts));
    }
    Store.del('ai_effort');
    Store.del('ai_style');
}
const aiCapField = model => (/(^|\/)(o\d|gpt-5)/i.test(model) ? 'max_completion_tokens' : 'max_tokens');
// 输出长度上限: 中文译文的 token 数大致不超过原文字符数的 1.5 倍, 再留些余量
const aiTokenCap = (chars, items) => Math.min(8192, Math.max(512, Math.ceil(chars * 1.5) + 32 * items + 256));

// 发出一次请求; extra 是提供商选项, cap 是输出长度上限(0 表示不限)
async function aiChat(cfg, messages, { extra = null, cap = 0, timeout = 60000 } = {}) {
    const body = { model: cfg.model, messages, stream: false, ...(extra || {}) };
    if (cap) body[aiCapField(cfg.model)] = cap;
    let res;
    try {
        res = await request({ method: 'POST', url: cfg.base + '/chat/completions', headers: aiHeaders(cfg.key), data: JSON.stringify(body), timeout, anonymous: true });
    } catch (err) { throw aiError(err); }
    const data = parseJSON(res.responseText, 'LLM 接口');
    const choice = data && Array.isArray(data.choices) && data.choices[0];
    const msg = (choice && choice.message) || {};
    const content = msg.content;
    const raw = typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => (p && p.text) || '').join('') : '';
    const inline = (/<think>([\s\S]*?)<\/think>/i.exec(raw) || [])[1] || ''; // 部分推理模型把思考过程放在正文里
    const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const finish = choice && choice.finish_reason;
    if (!text || (cap && finish === 'length')) {
        const err = new TranslateError(text ? 'LLM 输出达到长度上限' : 'LLM 接口返回内容为空' + (finish === 'length' ? '（输出被截断，可在提供商选项里关闭思考）' : ''));
        err.truncated = finish === 'length';
        throw err;
    }
    // 实际思考了多少: 优先用 usage 里的推理 token 数, 没有时按返回的思考内容估算
    const details = data.usage && data.usage.completion_tokens_details;
    const tokens = Number(details && details.reasoning_tokens) || 0;
    const thought = [msg.reasoning_content, msg.reasoning, inline].filter(s => typeof s === 'string').join('').trim();
    return { text, think: tokens ? `${tokens} tokens` : thought ? `约 ${thought.length} 字` : '' };
}
// 翻译请求: 带上提供商选项; 接口不接受(400)时不带选项重发, 成功后记下来, 这个模型以后不再发送这组选项
// 按不思考处理时按原文长度限制输出, 防止失控输出; 被截断或接口不认这个参数时去掉上限重发; 选项里自己写了上限时不再设置
async function aiCall(cfg, messages, { chars = 0, items = 1, timeout = 60000 } = {}) {
    const capFor = o => (chars && !(o && ('max_tokens' in o || 'max_completion_tokens' in o)) && !aiCaps(cfg.model).noCap && aiLean(cfg.model, o) ? aiTokenCap(chars, items) : 0);
    const send = async extra => {
        const cap = capFor(extra);
        try {
            return await aiChat(cfg, messages, { extra, cap, timeout });
        } catch (err) {
            const capErr = err.status === 400 && /max_(completion_)?tokens/i.test(err.message);
            if (!cap || !(err.truncated || capErr)) throw err;
            if (capErr) setAiCaps(cfg.model, { noCap: true });
            return aiChat(cfg, messages, { extra, timeout });
        }
    };
    const opts = aiSendOpts(cfg);
    if (!opts) return { ...await send(null), sent: '' };
    const sig = aiSig(opts);
    try {
        return { ...await send(opts), sent: sig };
    } catch (err) {
        if (err.status !== 400) throw err;
    }
    const r = await send(null);
    setAiCaps(cfg.model, { rejected: [...new Set([...(aiCaps(cfg.model).rejected || []), sig])] });
    console.warn(`[Glossa] 接口不接受提供商选项「${sig}」，这个模型以后不再发送`);
    return { ...r, sent: '', rejected: sig };
}
// 批量结果: 模型可能包一层 ```json 代码块或多说几句, 取出其中的 JSON 数组; 项数或类型不对返回 null
function parseAiList(text, n) {
    const s = String(text || '').replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '');
    const a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a < 0 || b <= a) return null;
    try {
        const v = JSON.parse(s.slice(a, b + 1));
        return Array.isArray(v) && v.length === n && v.every(x => typeof x === 'string') ? v : null;
    } catch (e) { return null; }
}
// 模型答非所问: 自我介绍、拒绝翻译、把原文当成提问来回答(经 Kiro 等代理转发时常见, 代理会加上自己的身份提示词)
// 每条规则带一个「原文提示」: 原文里本来就在说这件事(任何语言)时不算, 免得把正常译文当成拒绝; 没写时用规则本身检查原文
const AI_HINT = {
    translate: /translat|follow|翻[訳译譯]|従|перев|следов|번역|따르|tradu|[üu]bersetz/i,
    ai: /\bAI\b|人工[知智]能|ИИ|인공지능|language model|assistant|アシスタント|助手|ассистент/i,
    sorry: /sorry|apolog|申し訳|すみません|ごめん|抱歉|对不起|對不起|извин|простит|죄송|lo siento|d[ée]sol[ée]|entschuldig/i,
};
// 明显的拒绝: 正常译文里几乎不会出现, 不论长短都算; 旧缓存也只按这些剔除
const AI_REFUSAL_HARD = [
    [/\bnot an? translat(?:ion|or)\b/i],
    [/\bas an AI\b/i],
    [/\bI (?:can(?:no|['’])?t|won['’]?t|am unable to) (?:help|assist|translate|comply)(?: you)? with (?:that|this|your)\b/i],
    [/我不是(?:一个)?翻译(?:引擎|工具|器|模型)/, AI_HINT.translate],
];
// 自我介绍、婉拒: 正常译文里也可能出现(如「我无法翻译这个词」), 只在回复很短时才算
const AI_REFUSAL_SHORT = [
    [/(?:\b(?:I['’]?m|I am)\s+|我是\s*)(Kiro|Claude|ChatGPT|Gemini|Copilot)\b/i, 'name'], // 原文里出现同一个名字时不算
    [/\b(?:I['’]?m|I am) (?:an AI|a (?:large )?language model|an? (?:AI )?(?:assistant|development environment))\b|我是\s*(?:一个\s*)?(?:AI|人工智能)|作为(?:一个)?\s*(?:AI|人工智能)/i, AI_HINT.ai],
    [/我(?:无法|不能)(?:为你|帮你)?(?:翻译|遵循)/, AI_HINT.translate],
    [/抱歉[，,]?\s*我(?:无法|不能)/, AI_HINT.sorry],
    [/\bI appreciate (?:the|your) (?:message|request|question)\b/i],
];
const AI_SHORT_REPLY = 60;
// 回复是不是拒绝或自我介绍; hardOnly 时只认明显的拒绝
function aiRefused(src, out, hardOnly = false) {
    const s = String(src || ''), o = String(out || '').trim();
    const hit = ([re, hint]) => {
        const m = re.exec(o);
        if (!m) return false;
        if (hint === 'name') return !s.toLowerCase().includes(m[1].toLowerCase());
        return !(hint || re).test(s);
    };
    return AI_REFUSAL_HARD.some(hit) || (!hardOnly && o.length <= AI_SHORT_REPLY && AI_REFUSAL_SHORT.some(hit));
}
function aiNotTranslation(src, out) {
    const s = String(src || ''), o = String(out || '').trim();
    if (!o) return true;
    if (aiRefused(s, o)) return true;
    return s.trim().length >= 20 && o.length > s.length * 3 + 80; // 译文远长于原文: 多半是在回答问题
}
// 获取模型列表(GET /models); OpenRouter 等会列出模型支持的参数, 顺便记下能否思考
async function aiListModels(cfg) {
    if (!cfg.base) throw new TranslateError('请先填写接口地址');
    let res;
    try {
        res = await request({ method: 'GET', url: cfg.base + '/models', headers: aiHeaders(cfg.key), timeout: 20000, anonymous: true });
    } catch (err) { throw aiError(err); }
    const data = parseJSON(res.responseText, '模型列表');
    const items = Array.isArray(data) ? data : (data && (data.data || data.models)) || [];
    const ids = [], all = aiCapsAll();
    let meta = false;
    for (const m of items) {
        const id = String(typeof m === 'string' ? m : (m && (m.id || m.name)) || '').replace(/^models\//, '');
        if (!id) continue;
        ids.push(id);
        if (m && Array.isArray(m.supported_parameters)) {
            all[id] = { ...(all[id] || {}), effort: m.supported_parameters.some(p => /reasoning/.test(p)), src: 'meta' };
            meta = true;
        }
    }
    if (meta) Store.set('ai_caps', all);
    const chat = ids.filter(id => !AI_NON_CHAT.test(id));
    return [...new Set(chat.length ? chat : ids)].sort();
}
// 测试连接: 按当前设置发一条, 报告用时、实际发送的思考参数, 以及模型是否仍在思考
async function aiProbe(cfg) {
    if (!cfg.base || !cfg.model) throw new TranslateError('请先填写接口地址并选择模型');
    const t0 = Date.now();
    const r = await aiCall(cfg, [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: 'Hello, world!' }], { chars: 13, timeout: 30000 });
    return { ms: Date.now() - t0, ...r };
}

// 模型名模糊匹配: 按空格分词, 每个词先找连续子串, 找不到再按字符顺序匹配(gpt4o 能匹配 gpt-4o-mini); 连续命中、词首命中得分更高
function aiFuzzy(name, query) {
    const n = String(name).toLowerCase();
    const hits = [];
    let score = 0;
    for (const tok of String(query).toLowerCase().split(/\s+/).filter(Boolean)) {
        const at = n.indexOf(tok);
        if (at >= 0) {
            for (let i = 0; i < tok.length; i++) hits.push(at + i);
            score += 100 + tok.length * 10 - Math.min(at, 30) + (at === 0 || /[-_/.:]/.test(n[at - 1]) ? 20 : 0);
            continue;
        }
        let pos = -1, prev = -2, s = 0;
        for (const ch of tok) {
            const j = n.indexOf(ch, pos + 1);
            if (j < 0) return null;
            s += j === prev + 1 ? 6 : j === 0 || /[-_/.:]/.test(n[j - 1]) ? 4 : 1;
            hits.push(j);
            prev = pos = j;
        }
        score += s;
    }
    return { name, hits, score: score - n.length * 0.1 };
}
function aiFuzzyFilter(names, query) {
    return names.map(n => aiFuzzy(n, query)).filter(Boolean).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
// 引擎注册表: 每个引擎一个文件(engines/*.js), 按构建顺序注册; 顺序就是面板下拉框里的顺序
const ENGINES = {};

ENGINES['必应翻译'] = defineEngine({
    maxChars: 1000,
    session: null,
    pending: null,
    pendingCn: null,
    useCn: false,
    auth(force) {
        if (this.session && !force && Date.now() < this.session.expire) return Promise.resolve(this.session);
        // 正在鉴权的站点已被其他批次换掉时重新发起, 不复用旧站点的结果
        if (!this.pending || this.pendingCn !== this.useCn) {
            const wantCn = this.useCn;
            const p = (async () => {
                const base = wantCn ? 'https://cn.bing.com' : 'https://www.bing.com';
                const res = await request({ method: 'GET', url: base + '/translator', anonymous: true });
                const html = res.responseText || '';
                const IG = (/IG:"([^"]+)"/.exec(html) || [])[1];
                const IID = (/data-iid="([^"]+)"/.exec(html) || [])[1] || 'translator.5028';
                const abuse = /params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)/.exec(html);
                if (!IG || !abuse) throw new TranslateError('必应鉴权信息获取失败');
                let origin = base;
                try { if (res.finalUrl) origin = new URL(res.finalUrl).origin; } catch (e) { /* ignore */ }
                const cn = new URL(origin).hostname === 'cn.bing.com'; // 按实际落地站点记录(www 可能被跳转到 cn)
                const ttl = Math.min(Number(abuse[3]) || 3600000, 3600000);
                const session = { cn, origin, IG, IID, sigKey: abuse[1], sig: abuse[2], seq: 1, expire: Date.now() + ttl - 60000 };
                // 鉴权期间站点已被换掉: 迟到的结果只给本次请求用, 不写入共享会话
                if (this.useCn === wantCn) { this.useCn = cn; this.session = session; }
                return session;
            })().finally(() => { if (this.pending === p) this.pending = null; });
            this.pending = p;
            this.pendingCn = wantCn;
        }
        return this.pending;
    },
    async translate(text) {
        // 站点不可用/被拦截/限流时丢弃会话并换另一个站点; cn 取自本次实际使用的站点, 避免并发批次重复翻转
        const failover = cn => { if (this.useCn === cn) { this.session = null; this.useCn = !cn; } };
        let s = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            const tried = this.useCn;
            s = null;
            let res;
            try {
                s = await this.auth(attempt > 0);
                res = await request({
                    method: 'POST',
                    url: `${s.origin}/ttranslatev3?isVertical=1&IG=${s.IG}&IID=${s.IID}.${s.seq++}`,
                    data: formBody({ fromLang: 'auto-detect', to: 'zh-Hans', text, tryFetchingGenderDebiasedTranslations: 'true', ['tok' + 'en']: s.sig, key: s.sigKey }),
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': s.origin + '/translator' },
                    anonymous: true,
                });
            } catch (err) {
                failover(s ? s.cn : tried); // 鉴权失败/网络错误/被拦截: 下一次重试换站点
                throw err;
            }
            let data = null;
            try { data = JSON.parse(res.responseText); } catch (e) { /* 验证页等非 JSON 响应 */ }
            const item = Array.isArray(data) && data[0] && data[0].translations && data[0].translations[0];
            if (item && typeof item.text === 'string') return item.text;
            // 205: 会话过期或被限流, 同一会话重试没有意义: 立即换站点并报错
            if (res.status === 205 || (data && data.statusCode === 205)) {
                failover(s.cn);
                throw new TranslateError('必应翻译被限流或会话失效（205）');
            }
            // 其他 JSON 错误(如 statusCode 400)通常由文本本身引起, 换会话/站点无用: 直接报错
            if (data && typeof data === 'object' && !Array.isArray(data) && data.statusCode) {
                throw new TranslateError(`必应翻译返回异常（${data.statusCode}）`);
            }
            // 非 JSON(验证页等): 强制重新鉴权再试一次
        }
        failover(s.cn); // 重新鉴权后仍是验证页: 下次换另一个站点
        throw new TranslateError('必应翻译返回异常');
    },
});

ENGINES['谷歌翻译'] = defineEngine({
    maxChars: 800, batchSize: 16, batchChars: 800, // GET 请求, 控制 URL 长度
    prefer: 0,
    endpoints: [
        'https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=zh-CN',
        'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=zh-CN',
    ],
    async translateBatch(texts) {
        let lastErr;
        for (let i = 0; i < this.endpoints.length; i++) {
            const idx = (this.prefer + i) % this.endpoints.length;
            try {
                const url = this.endpoints[idx] + '&' + texts.map(t => 'q=' + enc(t)).join('&');
                const res = await request({ method: 'GET', url, anonymous: true, nocache: true });
                const data = parseJSON(res.responseText, '谷歌翻译');
                if (!Array.isArray(data)) throw new TranslateError('谷歌翻译返回格式异常');
                const list = texts.length === 1 && typeof data[0] === 'string' ? [data[0]] : data.map(item => (Array.isArray(item) ? item[0] : item));
                if (list.length !== texts.length || list.some(v => typeof v !== 'string')) throw new TranslateError('谷歌翻译返回格式异常');
                this.prefer = idx; // 记住可用的接口
                return list;
            } catch (err) {
                lastErr = err;
            }
        }
        throw lastErr;
    },
});

ENGINES['有道翻译mobile'] = defineEngine({
    maxChars: 2000,
    async translate(text) {
        const res = await request({
            method: 'POST',
            url: 'https://m.youdao.com/translate',
            data: formBody({ inputtext: text, type: 'AUTO' }),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            anonymous: true,
        });
        const block = /id="translateResult">([\s\S]*?)<\/ul>/.exec(res.responseText || '');
        const items = block ? [...block[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => htmlToText(m[1])) : [];
        if (!items.length) throw new TranslateError('有道翻译返回异常');
        return items.join('\n');
    },
});

ENGINES['彩云小译'] = defineEngine({
    maxChars: 3000, batchSize: 20, batchChars: 3000,
    TOKEN: 'token:qgemv4jr1y38jyq6vhvi',
    session: null,
    pending: null,
    auth(force) {
        if (this.session && !force) return Promise.resolve(this.session);
        if (!this.pending) {
            this.pending = (async () => {
                const browser_id = randomHex(32);
                const res = await request({
                    method: 'POST',
                    url: 'https://api.interpreter.caiyunai.com/v1/user/jwt/generate',
                    timeout: 30000,
                    headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'Origin': 'https://fanyi.caiyunapp.com' },
                    data: JSON.stringify({ browser_id }),
                });
                const jwt = parseJSON(res.responseText, '彩云小译').jwt;
                if (!jwt) throw new TranslateError('彩云小译鉴权失败');
                this.session = { browser_id, jwt };
                return this.session;
            })().finally(() => { this.pending = null; });
        }
        return this.pending;
    },
    async translateBatch(texts) {
        const lines = [], spans = [];
        for (const t of texts) {
            const ls = t.split('\n');
            spans.push([lines.length, ls.length]);
            lines.push(...ls);
        }
        for (let attempt = 0; attempt < 2; attempt++) {
            const s = await this.auth(attempt > 0); // jwt 失效时重新鉴权一次
            let res;
            try {
                res = await request({
                    method: 'POST',
                    url: 'https://api.interpreter.caiyunai.com/v1/translator',
                    timeout: 30000, // 彩云首个请求常需 10 秒以上
                    headers: { 'Content-Type': 'application/json', 'X-Authorization': this.TOKEN, 'T-Authorization': s.jwt },
                    data: JSON.stringify({ source: lines, trans_type: 'auto2zh', detect: true, browser_id: s.browser_id }),
                });
            } catch (err) {
                // jwt 过期时服务端返回 401/403: 丢弃缓存的 jwt, 重新鉴权再试一次
                if ([401, 403].includes(err.status)) {
                    if (this.session === s) this.session = null;
                    if (attempt === 0) continue;
                }
                throw err;
            }
            const data = parseJSON(res.responseText, '彩云小译');
            if (Array.isArray(data.target) && data.target.length === lines.length) {
                const out = data.target.map(caiyunDecode);
                return spans.map(([start, n]) => out.slice(start, start + n).join('\n'));
            }
        }
        throw new TranslateError('彩云小译返回异常');
    },
});

// 用户自己配置的大模型(OpenAI 兼容接口): 批量时让模型按 JSON 数组返回, 格式不对就逐条翻译
ENGINES[AI_ENGINE] = defineEngine({
    keyId: 'ai', // 需要用户配置: 不作为其他引擎失败时的备用, 免得悄悄消耗付费额度
    // 小批量、高并发: 模型要写完整批才返回, 批越大首段出现越晚; 拆小后各批并行, 先完成的先显示
    maxChars: 2000, batchSize: 4, batchChars: 1200, concurrency: 6, // 并发遇到限流会自动减半, 见 Translator.throttle
    ready() { const c = aiCfg(); return !!(c.base && c.model); },
    cacheTag() { return aiCfg().model; }, // 换模型后不沿用旧模型的缓存译文
    // 旧版本可能把拒绝翻译的回复存成了译文; 只按明显的拒绝剔除, 免得误判的正常译文每次都重新付费请求
    badCache: (text, value) => !String(value || '').trim() || aiRefused(text, value, true),
    async translateBatch(texts) {
        const cfg = aiCfg();
        if (!cfg.base || !cfg.model) throw new TranslateError('LLM 翻译未配置：请在控制面板「全局设置 → LLM 翻译」填写接口地址并选择模型', { fatal: true });
        const caps = () => aiCaps(cfg.model);
        const plain = t => aiCall(cfg, [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: t }], { chars: t.length }).then(r => r.text);
        // 按 JSON 数组发送: 模型更容易把原文当成待处理的数据, 答非所问时也解析不出数组, 能直接识别
        // 格式不对且回复不是拒绝翻译时计数, 连续 AI_JSON_FAILS 次后这个模型改为逐条直接发原文
        const asJson = async list => {
            const input = JSON.stringify(list);
            const r = await aiCall(cfg, [{ role: 'system', content: AI_BATCH_PROMPT }, { role: 'user', content: input }], { chars: input.length, items: list.length });
            const out = parseAiList(r.text, list.length);
            if (out) { if (caps().jsonFails) setAiCaps(cfg.model, { jsonFails: 0 }); return { out }; }
            if (aiNotTranslation(input, r.text)) return { refused: true };
            const n = (caps().jsonFails || 0) + 1;
            setAiCaps(cfg.model, { jsonFails: n, ...(n >= AI_JSON_FAILS ? { noJson: true } : {}) });
            if (n === AI_JSON_FAILS) console.warn(`[Glossa] 「${cfg.model}」多次没有按 JSON 格式返回，以后改为逐条直接发送原文`);
            return {};
        };
        // 单条: 先按 JSON 发, 拒绝翻译时再试一次, 格式不对时改为直接发原文; 仍不是译文时按「失败时自动切换引擎」改用免 Key 引擎翻这一条
        const one = async t => {
            let json = !caps().noJson;
            for (let attempt = 0; attempt < 2; attempt++) {
                if (json) {
                    const r = await asJson([t]);
                    if (r.out && !aiNotTranslation(t, r.out[0])) return { text: r.out[0] };
                    if (!r.out && !r.refused) json = false;
                } else {
                    const text = await plain(t);
                    if (!aiNotTranslation(t, text)) return { text };
                }
            }
            const fb = CFG.auto_switch ? Translator.fallbackOrder().find(n => !Translator.recentlyFailed(n)) : null;
            console.warn(`[Glossa] LLM 没有返回译文（拒绝翻译或答非所问）${fb ? `，这一条改用「${fb}」` : ''}`);
            if (fb) { try { return { text: (await translateWith(ENGINES[fb], [t]))[0], via: fb }; } catch (e) { /* 备用引擎也失败: 按失败显示 */ } }
            return { text: '' };
        };
        const out = new Array(texts.length).fill(''), via = new Array(texts.length).fill(null);
        const done = () => { if (via.some(Boolean)) out.via = via; return out; };
        if (texts.length === 1) { const r = await one(texts[0]); out[0] = r.text; via[0] = r.via || null; return done(); }
        let todo = texts.map((t, i) => i);
        if (!caps().noJson) {
            const r = await asJson(texts);
            if (r.out) todo = todo.filter(i => { if (aiNotTranslation(texts[i], r.out[i])) return true; out[i] = r.out[i]; return false; });
            else console.warn('[Glossa] LLM 没有按格式返回批量结果，改为逐条翻译');
            if (!todo.length) return out;
        }
        // 逐条翻译(格式可靠的模型每批最多 2 条同时, 不按 JSON 发送的模型全部同时): 单条因内容被拒(400 等)只让这一条报错; 限流、配置、网络与 5xx 错误抛给上层退避/重试(整批重发)
        const isHard = err => !err || err.fatal || !err.status || err.status === 429 || err.status >= 500 || [401, 403, 404, 456].includes(err.status);
        let next = 0, hard = null, firstErr = null, ok = texts.length - todo.length;
        const worker = async () => {
            while (next < todo.length && !hard) {
                const i = todo[next++];
                try { const r = await one(texts[i]); out[i] = r.text; via[i] = r.via || null; ok++; } catch (err) { firstErr = firstErr || err; if (isHard(err)) hard = err; }
            }
        };
        await Promise.all(Array.from({ length: caps().noJson ? todo.length : Math.min(2, todo.length) }, worker));
        if (hard) throw hard;
        if (!ok && firstErr) throw firstErr; // 全部失败: 按整批失败处理
        return done();
    },
});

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

/* ============================ 翻译队列(去重 / 合批 / 并发控制 / 重试 / 长文本切分) ============================ */

const Translator = {
    MAX_CONCURRENCY: 4,
    BATCH_WAIT: 40,
    limit: 0,     // 当前并发上限: 从引擎上限开始, 遇到限流减半, 连续成功后逐步恢复
    okStreak: 0,
    holdUntil: 0,   // 限流时按 Retry-After 暂停发出新请求(进行中的请求不受影响)
    holdTimer: null,
    engineName: null,
    engine: null,
    inflight: new Map(),
    queue: [],
    active: 0,
    timer: null,
    FAILURE_COOLDOWN: 15000, // 所有引擎都失败后暂停请求的时长
    downUntil: 0,
    downErr: null,
    downTimer: null,
    preferred: null,         // 用户选择的引擎(自动切换不改变它)
    listeners: new Set(),    // 状态变化(切换引擎/进入或解除冷却)的订阅者: 悬浮球状态、冷却结束后重扫
    onChange(fn) { this.listeners.add(fn); },
    emit() {
        for (const fn of this.listeners) {
            try { fn(); } catch (e) { console.warn('[Glossa] 状态回调出错', e); }
        }
    },
    use(name) {
        this.preferred = name;
        this.switchTo(name);
    },
    resetRate() { // 并发上限、限流等待清零; 清掉旧的等待定时器, 队列不空就续跑
        this.limit = 0; this.okStreak = 0; this.holdUntil = 0;
        clearTimeout(this.holdTimer); this.holdTimer = null;
        if (this.queue && this.queue.length) setTimeout(() => this.pump(), 0);
    },
    switchTo(name) {
        const changed = this.engineName !== name;
        this.engineName = name;
        this.engine = ENGINES[name] || null;
        if (changed) { this.resetRate(); this.emit(); } // 换引擎后并发上限按新引擎重新计算
    },
    async translate(text, urgent = false) {
        if (!this.engine) throw new TranslateError('未选择翻译引擎', { fatal: true });
        const chunks = splitText(text, this.engine.maxChars || 1000);
        const results = await Promise.all(chunks.map(c => (c.trim() ? this.translateUnit(c, urgent) : Promise.resolve({ text: c, engine: null }))));
        const engine = [...new Set(results.map(r => r.engine).filter(Boolean))].join(' + ') || this.engineName;
        const texts = results.map(r => r.text);
        return { text: chunks.length === 1 ? texts[0] : joinChunks(chunks, texts), engine };
    },
    translateUnit(text, urgent = false) {
        const key = Cache.key(cacheName(this.engineName), text);
        const cached = Cache.get(key);
        // 引擎可以判定旧缓存无效(如 LLM 把拒绝翻译的回复存成了译文): 无效时重新翻译
        if (cached != null && !(this.engine && this.engine.badCache && this.engine.badCache(text, cached))) return Promise.resolve({ text: cached, engine: this.engineName });
        // 进行中的请求按原文去重(与引擎无关): 自动切换后同一原文不会重复请求
        if (this.inflight.has(text)) {
            if (urgent) this.promote(text);
            return this.inflight.get(text);
        }
        const promise = new Promise((resolve, reject) => {
            const item = { text, resolve, reject, urgent }; // 缓存在完成时按实际引擎写入
            const at = urgent ? this.queue.findIndex(q => !q.urgent) : -1; // 可视区内的先翻译
            if (at < 0) this.queue.push(item); else this.queue.splice(at, 0, item);
            this.schedule();
        }).finally(() => this.inflight.delete(text));
        this.inflight.set(text, promise);
        return promise;
    },
    maxConc() {
        const cap = (this.engine && this.engine.concurrency) || this.MAX_CONCURRENCY;
        if (!this.limit || this.limit > cap) this.limit = cap;
        return this.limit;
    },
    throttle() { this.limit = Math.max(1, Math.floor(this.maxConc() / 2)); this.okStreak = 0; },
    relax() {
        const cap = (this.engine && this.engine.concurrency) || this.MAX_CONCURRENCY;
        if (this.limit < cap && ++this.okStreak >= 4) { this.limit++; this.okStreak = 0; this.pump(); }
    },
    // 已在排队的同一段原文又以可视区请求到来(页面上重复出现的文字): 提前到优先区; 已标记的元素之后滚进可视区不会走到这里
    promote(text) {
        const i = this.queue.findIndex(q => q.text === text && !q.urgent);
        if (i < 0) return;
        const [item] = this.queue.splice(i, 1);
        item.urgent = true;
        const at = this.queue.findIndex(q => !q.urgent);
        if (at < 0) this.queue.push(item); else this.queue.splice(at, 0, item);
    },
    schedule() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.pump(); }, this.BATCH_WAIT);
    },
    takeBatch() {
        const engine = this.engine;
        if (!engine || !engine.translateBatch) return [this.queue.shift()]; // 翻译已关闭时 run() 会直接拒绝
        const batch = [];
        let chars = 0;
        while (this.queue.length && batch.length < (engine.batchSize || 1)) {
            const next = this.queue[0];
            if (batch.length && chars + next.text.length > (engine.batchChars || Infinity)) break;
            batch.push(this.queue.shift());
            chars += next.text.length;
        }
        return batch;
    },
    pump() {
        const hold = this.holdUntil - Date.now();
        if (hold > 0) { // 限流等待中: 到点后再按新的并发上限取批
            if (!this.holdTimer) this.holdTimer = setTimeout(() => { this.holdTimer = null; this.pump(); }, hold + 20);
            return;
        }
        const max = this.maxConc();
        while (this.active < max && this.queue.length) {
            const batch = this.takeBatch();
            this.active++;
            this.run(batch).finally(() => {
                this.active--;
                if (this.queue.length) this.pump();
            });
        }
    },
    async run(batch) {
        const texts = batch.map(item => item.text);
        let lastErr;
        for (;;) {
            if (this.isDown() || !this.engine) break; // 冷却中, 或翻译已在运行中被关闭
            const name = this.engineName, engine = this.engine;
            // 还有备用引擎时少重试一次以尽快切换; 其他批次已切换引擎或已进入冷却时, 立即放弃当前引擎
            // 需要用户配置的引擎(LLM 翻译)不自动切换: 出错直接提示, 不悄悄把内容发给用户没选的服务
            const keyed = !!engine.keyId;
            const retries = keyed ? 2 : CFG.auto_switch && this.hasFallback(name) ? 2 : 3;
            const cname = cacheName(name); // 发起时固定缓存键: 请求途中换了模型, 结果也不会记到新模型名下
            try {
                const results = await withRetry(() => translateWith(engine, texts).catch(err => { throw markFatalForKeyed(engine, err); }), retries, 600,
                    () => this.engineName === name && !this.isDown());
                this.failedAt.delete(name);
                this.keyed400 = 0;
                this.relax();
                // 冷却期间仍有引擎成功: 解除冷却并改用它
                if (this.isDown()) {
                    this.downUntil = 0;
                    this.downErr = null;
                    this.failedAt = this.failedSnapshot || new Map(); // 恢复冷却前的失败记录, 避免马上又去试已知故障的引擎
                    this.failedAt.delete(name);
                    this.switchTo(name);
                    clearTimeout(this.downTimer);
                    this.emit();
                }
                batch.forEach((item, i) => {
                    const value = String(results[i] == null ? '' : results[i]);
                    if (!value.trim()) { const e = new TranslateError('翻译异常'); e.engine = name; return item.reject(e); } // 空结果按失败显示, 「重试失败项」能找到它
                    const via = results.via && results.via[i];
                    if (via) return item.resolve({ text: value, engine: via }); // 这一条改用了其他引擎: 不记入当前引擎的缓存, 下次仍先用当前引擎
                    Cache.set(Cache.key(cname, item.text), value);
                    item.resolve({ text: value, engine: name });
                });
                return;
            } catch (err) {
                lastErr = err;
                if (err && typeof err === 'object' && !err.engine) err.engine = name; // 出错提示显示实际报错的引擎
                // 等待期间引擎已被用户或其他批次换掉: 不归咎当前选择的引擎, 直接用新引擎重试(关闭翻译则结束)
                if (this.engineName !== name) { if (!this.engine) break; continue; }
                // 400 多是这一批内容本身的问题(审核、过长): 只让这一批报错; 其他错误(Key/地址/模型/网络)进入冷却并提示
                // LLM 限流(429): 并发减半, 按 Retry-After(或 4/8/12/16 秒)等待后只重试这一批, 不进入全局暂停; 重试 4 次后仍限流才暂停
                if (keyed && err && err.status === 429 && batch.every(it => (it.rateHits || 0) < 4)) {
                    const hits = Math.max(...batch.map(it => (it.rateHits = (it.rateHits || 0) + 1)));
                    if (Date.now() >= this.holdUntil) this.throttle(); // 多批同时限流: 同一等待窗口内只减半一次
                    const wait = Math.min(30000, (err.retryAfter > 0 ? err.retryAfter * 1000 : 4000 * hits) + Math.random() * 500);
                    this.holdUntil = Math.max(this.holdUntil, Date.now() + wait);
                    console.warn(`[Glossa] 「${name}」限流，并发降为 ${this.limit}，${Math.round(wait / 1000)} 秒后重试`);
                    this.queue.unshift(...batch); // 放回队首并释放名额: 等待结束后由 pump() 按新的并发上限重新取批
                    return;
                }
                if (keyed) {
                    // 不少服务对「模型不存在」也返回 400: 连续 3 批 400 或报错提到 model 时按配置错误处理, 免得每批都报错
                    const bad400 = err.status === 400 && (++this.keyed400 >= 3 || /model/i.test(err.message || ''));
                    if ((err.status !== 400 || bad400) && !this.isDown()) this.markDown(err, name);
                    break;
                }
                if (!CFG.auto_switch) { if (!this.isDown()) this.markDown(err, name); break; } // 不切换, 只冷却
                if (!this.switchFrom(name, err)) break;
            }
        }
        const err = this.isDown() ? this.downErr : (lastErr || new TranslateError('翻译已关闭', { fatal: true }));
        batch.forEach(item => item.reject(err));
    },
    // 自动切换: 仅当前页面生效, 不修改用户保存的引擎选择
    FAIL_TTL: 60000,         // 引擎失败后这段时间内不会再被自动切换选中
    failedAt: new Map(),
    keyed400: 0, // LLM 翻译连续返回 400 的批次数
    recentlyFailed(n) { return Date.now() - (this.failedAt.get(n) || 0) < this.FAIL_TTL; },
    fallbackOrder() {
        return Object.keys(ENGINES).filter(n => !ENGINES[n].keyId); // 需要用户配置的引擎(LLM 翻译)不作为备用, 免得悄悄消耗付费额度
    },
    switchFrom(failedName, err) {
        if (this.isDown()) return false;
        if (this.engineName !== failedName) return true; // 其他批次已切换, 直接用新引擎重试
        this.failedAt.set(failedName, Date.now());
        const next = this.fallbackOrder().find(n => !this.recentlyFailed(n));
        if (!next) { this.markDown(err); return false; }
        console.warn(`[Glossa] 「${failedName}」不可用（${(err && err.message) || err}），本页自动切换为「${next}」`);
        this.switchTo(next);
        return true;
    },
    hasFallback(name) {
        return this.fallbackOrder().some(n => n !== name && !this.recentlyFailed(n));
    },
    isDown() { return Date.now() < this.downUntil; },
    // 全部引擎失败(或关闭自动切换时当前引擎失败): 进入冷却期, 期间新请求直接失败, 不再占用并发;
    // 冷却后从用户选择的引擎重新开始
    markDown(err, single) {
        const msg = (err && err.message) || String(err);
        this.downUntil = Date.now() + this.FAILURE_COOLDOWN;
        const what = single ? `「${single}」不可用` : '所有翻译引擎均不可用';
        this.downErr = new TranslateError(`${what}（${msg}），${this.FAILURE_COOLDOWN / 1000} 秒内暂停请求`);
        // 冷却类错误: 页面上不逐条提示, 冷却结束后自动重试; Key 无效/额度用完等致命错误重试无用, 直接提示
        this.downErr.cooldown = !(err && err.fatal);
        this.failedSnapshot = new Map(this.failedAt);
        this.failedAt.clear();
        if (this.preferred && ENGINES[this.preferred]) this.switchTo(this.preferred);
        console.warn('[Glossa] ' + this.downErr.message);
        clearTimeout(this.downTimer);
        this.downTimer = setTimeout(() => this.emit(), this.FAILURE_COOLDOWN + 50); // 冷却结束: 通知重扫与刷新状态
        this.emit();
    },
    resetFailures() {
        this.downUntil = 0;
        this.downErr = null;
        this.failedSnapshot = null;
        this.failedAt.clear();
        this.keyed400 = 0;
        this.resetRate(); // 手动重试时并发上限也恢复
        if (this.preferred && ENGINES[this.preferred]) this.switchTo(this.preferred); // 手动重试从用户选择的引擎重新开始
        clearTimeout(this.downTimer);
        this.emit();
    },
};

// 只有需要用户配置的引擎(LLM 翻译)才把 400/401/403/404/456 视为致命错误(不再重试); 免 Key 引擎的这些状态多为临时拦截/限流, 照常重试
function markFatalForKeyed(engine, err) {
    if (err && engine && engine.keyId && err.status === 429) err.rateLimited = true;
    if (err && engine && engine.keyId && [400, 401, 403, 404, 456].includes(err.status)) {
        err.fatal = true;
        if (!err.keyHinted) {
            err.keyHinted = true;
            err.message += err.status === 404 ? '，请检查接口地址与模型名' : err.status === 400 ? '，可检查模型名与提供商选项' : '，请检查 API Key 与额度';
        }
    }
    return err;
}

// 用指定引擎翻译一组文本: 按该引擎的长度/批量上限重新切分与合批
async function translateWith(engine, texts) {
    const pieces = texts.map(t => splitText(t, engine.maxChars || 1000));
    const flat = pieces.flat();
    let out = [];
    const via = []; // 引擎对某几条改用了其他引擎时(translateBatch 结果带 via), 按原文记下实际引擎
    if (engine.translateBatch) {
        for (let i = 0; i < flat.length;) {
            let j = i, chars = 0;
            while (j < flat.length && j - i < (engine.batchSize || 1) && (j === i || chars + flat[j].length <= (engine.batchChars || Infinity))) {
                chars += flat[j].length;
                j++;
            }
            const r = await engine.translateBatch(flat.slice(i, j));
            out.push(...r);
            for (let q = 0; q < r.length; q++) via.push((r.via && r.via[q]) || null);
            i = j;
        }
    } else {
        out = await Promise.all(flat.map(t => engine.translate(t)));
    }
    let k = 0;
    const by = [];
    const result = pieces.map((ch, n) => {
        const res = out.slice(k, k + ch.length);
        const v = [...new Set(via.slice(k, k + ch.length).filter(Boolean))];
        if (v.length) by[n] = v.join(' + ');
        k += ch.length;
        return ch.length === 1 ? res[0] : joinChunks(ch, res);
    });
    if (by.length) result.via = by;
    return result;
}

/* ============================ DOM 工具 ============================ */

const MARK = 'translate';            // data-translate 标记
const NODE_CLASS = 'translate-processed-node';
const claimed = new WeakSet();       // 正在处理/已处理的元素(弱引用, 不阻止 GC)
const silentRetries = new WeakMap(); // 元素因冷却被静默重试的次数

// 撤销标记, 让元素在下次扫描时重新处理(冷却、关闭翻译、规则变化、元素被移出页面时用)
function release(el) {
    if (el && el.dataset) delete el.dataset[MARK];
    claimed.delete(el);
}

function isOwnNode(el) {
    return !!(el.closest && el.closest('.' + NODE_CLASS));
}

function baseSelector(selector, customFilter) {
    return () => {
        let items = Array.from(document.querySelectorAll(selector)).filter(item =>
            !item.dataset[MARK] &&
            !claimed.has(item) &&
            !isOwnNode(item) &&
            !Array.from(item.children).some(child => child.dataset && child.dataset[MARK]));
        if (customFilter) items = customFilter(items);
        return items;
    };
}

function baseTextGetter(e) {
    return e.innerText || e.textContent || '';
}

function unclamp(el) {
    if (!el || el.nodeType !== 1) return;
    // 部分站点(如 YouTube 新版评论)的自定义元素会覆盖 style 属性, 不能假定其为 CSSStyleDeclaration
    try {
        const s = el.style;
        if (s && typeof s.setProperty === 'function') {
            s.setProperty('-webkit-line-clamp', 'unset');
            s.setProperty('max-height', 'unset');
            return;
        }
    } catch (e) { /* 回退到 style 属性 */ }
    try {
        const cur = el.getAttribute('style') || '';
        if (!/line-clamp:\s*unset/.test(cur)) {
            const sep = cur && !cur.trim().endsWith(';') ? ';' : '';
            el.setAttribute('style', cur + sep + '-webkit-line-clamp:unset;max-height:unset');
        }
    } catch (e) { /* 忽略 */ }
}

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

// 译文前的引擎小标签用英文短名: 必应翻译 → Bing, 有道翻译mobile → Youdao; 多引擎分段时逐个转换
const ENGINE_LABEL = {
    '必应翻译': 'Bing', '谷歌翻译': 'Google', '有道翻译mobile': 'Youdao', '彩云小译': 'Caiyun',
    [AI_ENGINE]: 'LLM',
};
const shortOne = name => ENGINE_LABEL[name]
    || String(name || '').replace(/（.*?）|\(.*?\)/g, '').replace(/mobile$|\s*API$/i, '').replace(/翻译$/, '').trim() || name;
const shortEngine = name => String(name || '').split(' + ').map(shortOne).join(' + ');
// 面板下拉框和悬停提示里的引擎名(存储键仍是原名)
const engineDisplay = name => (name === AI_ENGINE ? 'LLM 翻译' : name);

function engineBadge(name) {
    const b = document.createElement('span');
    b.className = NODE_CLASS;
    b.dataset[MARK] = 'processed';
    b.textContent = shortEngine(name);
    b.title = String(name || '').split(' + ').map(engineDisplay).join(' + ');
    b.style.cssText = 'display:inline-block;font-size:0.72em;line-height:1.35;padding:0 0.35em;margin-right:0.45em;border:1px solid currentColor;border-radius:0.3em;opacity:0.7;vertical-align:0.08em;user-select:none;white-space:nowrap;letter-spacing:0.02em';
    return b;
}

let bulkRetry = false; // 「重试失败项」批量重试时只重置一次失败记录
function retryElement(element, spanNode) {
    spanNode.remove();
    release(element);
    silentRetries.delete(element);
    if (!bulkRetry) Translator.resetFailures(); // 手动重试不受冷却限制
    Scanner.schedule();
}

function baseTextSetter({ element, translatorName, text, rawText, rule, option, error }) {
    const replace = !error && !option.noReplace && optionSetting('replace_translate', rule, option); // 链接类标题不做替换, 否则链接失效
    const showInfo = optionSetting('show_info', rule, option);
    const compact = !!option.compact; // 聊天/标题: 译文紧跟原文
    const spanNode = document.createElement('span');
    spanNode.className = NODE_CLASS;
    spanNode.dataset[MARK] = 'processed';
    // 非替换: 译文另起一行并稍微淡化, 与原文区分; 普通内容左侧再加细线、字号略小, compact 只换行; 替换模式保持行内原样
    spanNode.style.cssText = replace ? 'white-space:pre-wrap'
        : compact ? 'display:block;white-space:pre-wrap;margin-top:0.15em;opacity:0.78' + (option.small ? ';font-size:0.7em;font-weight:normal;line-height:1.4' : '')
        : 'display:block;white-space:pre-wrap;margin-top:0.4em;padding-left:0.6em;border-left:2px solid rgba(128,128,128,0.35);opacity:0.8;font-size:0.95em';
    const fill = body => {
        spanNode.replaceChildren();
        if (showInfo) spanNode.append(engineBadge(translatorName));
        spanNode.append(body);
    };
    const stop = ev => { ev.preventDefault(); ev.stopPropagation(); };

    if (error) {
        const brief = error.length > 40 ? error.slice(0, 40) + '…' : error; // 完整原因放在悬停提示里
        fill(`翻译出错：${brief}（点击重试）`);
        spanNode.title = error;
        spanNode.dataset.translateError = '1'; // 面板「重试失败项」据此批量重试
        spanNode.style.cursor = 'pointer';
        spanNode.style.opacity = '0.7';
        spanNode.addEventListener('click', ev => { stop(ev); retryElement(element, spanNode); });
        element.appendChild(spanNode);
    } else if (replace) {
        // 替换模式: 保留原节点(链接/@/表情不丢失), 点击译文切换原文
        const originals = Array.from(element.childNodes);
        fill(text || '翻译异常');
        spanNode.title = rawText + '\n\n（点击切换原文）';
        spanNode.style.cursor = 'pointer';
        const back = document.createElement('span');
        back.className = NODE_CLASS;
        back.dataset[MARK] = 'processed';
        back.textContent = ' [译]';
        back.style.cssText = 'cursor:pointer;opacity:0.6;font-size:0.85em';
        back.title = '点击切换译文';
        spanNode.addEventListener('click', ev => { stop(ev); element.replaceChildren(...originals, back); });
        back.addEventListener('click', ev => { stop(ev); element.replaceChildren(spanNode); });
        element.replaceChildren(spanNode);
    } else {
        fill(text || '翻译异常');
        element.appendChild(spanNode);
    }
    unclamp(element);
    return spanNode;
}

// 推特/X 类: 移除行数限制(译文本身已是块状显示)
function clampFreeSetter(options) {
    unclamp(options.element);
    baseTextSetter(options);
}

// YouTube 类: 展开被折叠的评论/简介
function expandSetter(options) {
    baseTextSetter(options);
    const el = options.element;
    const hosts = [el.parentNode && el.parentNode.parentNode, el.closest && el.closest('ytd-expander,#expander')];
    for (const host of new Set(hosts)) {
        try { if (host && host.removeAttribute) host.removeAttribute('collapsed'); } catch (e) { /* 忽略 */ }
    }
}

/* ============================ 站点规则 ============================ */
// 按顺序匹配, 取第一条命中且启用的规则; 更具体的规则必须放在通用规则之前

// 翻译位置: id 是存储设置用的稳定标识(不要改); name 是面板里的显示名
// 默认使用通用的读取/插入方式, extra 覆盖或追加字段
const opt = (id, name, selector, extra) => ({ id, name, selector, textGetter: baseTextGetter, textSetter: baseTextSetter, ...extra });
// 标题: 译文紧跟原文, 不做替换(多为链接, 替换后点击无法跳转), 受「翻译标题」开关控制
const TITLE = { compact: true, noReplace: true, title: true };
// 列表/侧栏里的标题: 专门的读取与插入方式; place(元素, 译文) 决定译文插在哪, 「翻译中」动画也放在同一位置(标题下方)
const listTitleOpt = (id, name, selector, place) => opt(id, name, selector, { textGetter: listTitleText, textSetter: listTitleSetter(place), pendingPlace: place, noReplace: true, title: true });

// 类名被混淆的页面(Steam 新版商店页): 在容器内找直接含有较长文字的元素;
// 默认跳过链接/按钮(用户名、游戏时长等)和筛选器(label、下拉列表项里的说明文字)
// inside: 只取位于该选择器容器内的文字(如整张评测卡片是 [role=button] 时, 卡片本身不算要跳过的按钮)
// visibleOnly: 跳过 display:none 的元素(Steam 活动卡片的悬停层里有一份重复的摘要)
function ownTextOf(el) {
    return Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
}
// exclude: 额外的排除条件(如 Steam 评测里的 PC 配置)
function textBlockSelector(rootSelector, { minLen = 40, tags = 'div,p,span', allowLinks = false, inside = '', visibleOnly = false, exclude = null } = {}, extraSelector = '') {
    const extra = extraSelector ? baseSelector(extraSelector) : null;
    const skip = (allowLinks ? '' : 'a,') + '[role=button],button,label,[role=listitem],[role=dialog],[role=tooltip]';
    return () => {
        const out = [];
        for (const root of document.querySelectorAll(rootSelector)) {
            for (const el of root.querySelectorAll(tags)) {
                if (el.dataset[MARK] || claimed.has(el) || isOwnNode(el)) continue;
                if (el.parentElement && el.parentElement.closest('[data-' + MARK + ']')) continue; // 所在评测已翻译过: 不再单独翻译其中的剧透/小标题
                if (el.querySelector('[data-' + MARK + ']')) continue; // 内部已有翻译过的块: 外层再翻会把译文也读进去
                // inside 取 root 内最外层的匹配(卡片本身), 卡片里嵌套的 role=button(Read More、投票等)仍按按钮跳过
                let box = inside ? el.closest(inside) : null;
                while (box && box.parentElement) {
                    const up = box.parentElement.closest(inside);
                    if (!up || !root.contains(up)) break;
                    box = up;
                }
                if (inside && (!box || !root.contains(box))) continue; // 卡片必须在 root 内, root 外层的匹配不算
                const blocker = el.closest(skip);
                // 只看 root 内部的链接/按钮; root 本身或其外层(如整张活动卡片外的 role=button)不算
                if (blocker && blocker !== root && root.contains(blocker) && !(box && (blocker === box || blocker.contains(box)))) continue;
                if (ownTextOf(el).length < minLen) continue;
                if (exclude && exclude(el)) continue;
                if (visibleOnly && !el.getClientRects().length) continue;
                if (out.some(o => o.contains(el))) continue;
                out.push(el);
            }
        }
        return extra ? out.concat(extra()) : out;
    };
}

// Steam 社区评测卡片: 去掉卡片里的发布日期/抢先体验/免费获得等标记
const steamCardText = e => Array.from(e.childNodes)
    .filter(n => !(n.nodeType === 1 && n.matches('.date_posted,.early_access_review,.received_compensation')))
    .map(n => (n.nodeName === 'BR' ? '\n' : n.textContent)).join('').trim();

// 标题类元素: 只取第一个链接的文字(不含站点名等附加信息)
const firstLinkText = sel => e => { const a = e.querySelector(sel); return a ? a.textContent : ''; };

/* ---------- 长文按段落翻译 ---------- */
// 像 GitHub 那样每段译文紧跟在该段下面, 不再整块翻译后把译文堆在最底下:
// 段落/列表项/小标题等块级元素各算一段; 直接用 <br> 排版的文字(老式 BBCode: Nexus 模组描述、创意工坊、Steam 老游戏描述)
// 按空行(两个 <br>)或块级元素分段, 每段包进一个 span 再翻译; 单个 <br> 算段内换行
const PARA_CLASS = 'translate-para';
const BLOCK_TAGS = new Set(['DIV', 'P', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH',
    'BLOCKQUOTE', 'PRE', 'HR', 'IMG', 'IFRAME', 'VIDEO', 'FIGURE', 'SECTION', 'ARTICLE', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY', 'CENTER', 'FORM']);
const BLOCK_SEL = 'div,p,ul,ol,li,h1,h2,h3,h4,h5,h6,table,blockquote,pre,dl,details,section,article,center,[role=paragraph]';
const LEAF_SEL = 'p,li,h1,h2,h3,h4,h5,h6,dt,dd,td,th,summary,div,[role=paragraph]';
const PARA_BOUNDARY = 'pre,.bb_code,script,style,noscript,textarea,.bbc_spoiler_show'; // 分段时当作边界, 不并入段落
const PARA_SKIP = 'pre,.bb_code,script,style,noscript,textarea,.bbc_spoiler_show'; // 不翻译: 代码块、Nexus 剧透的「Show」按钮
const RE_SPOILER_LABEL = /^\s*Spoiler:?\s*$/i;
const hasWords = s => /\p{L}{2}/u.test(s || '');
const isBlankText = n => n.nodeType === 3 && !n.textContent.trim();
function lastSolid(nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) if (!isBlankText(nodes[i])) return nodes[i];
    return null;
}
// 是否含空行: 某个 <br> 前面(跳过空白文字)紧挨着另一个 <br>
function hasDoubleBr(el) {
    for (const br of el.getElementsByTagName('br')) {
        let p = br.previousSibling;
        while (p && isBlankText(p)) p = p.previousSibling;
        if (p && p.nodeName === 'BR') return true;
    }
    return false;
}
function wrapGroup(nodes) {
    let a = 0, b = nodes.length;
    while (a < b && (nodes[a].nodeName === 'BR' || isBlankText(nodes[a]))) a++;
    while (b > a && (nodes[b - 1].nodeName === 'BR' || isBlankText(nodes[b - 1]))) b--;
    const part = nodes.slice(a, b);
    if (!part.length || !hasWords(part.map(n => n.textContent).join(''))) return;
    const w = document.createElement('span');
    w.className = PARA_CLASS;
    part[0].parentNode.insertBefore(w, part[0]);
    w.append(...part);
}
// 容器的子树有变化(站点追加内容, 包括内层元素里追加)时才重新分段; 已包好的段落和译文节点都当作边界, 重复分段不会重复包裹
const splitSeen = new WeakMap();
const treeSize = el => el.childNodes.length + ':' + el.getElementsByTagName('*').length;
function splitParagraphs(box, depth = 0) {
    if (depth > 10 || (depth === 0 && splitSeen.get(box) === treeSize(box))) return;
    let group = [];
    const flush = () => { if (group.length) wrapGroup(group); group = []; };
    for (const node of Array.from(box.childNodes)) {
        if (node.nodeType === 3) { group.push(node); continue; }
        if (node.nodeType !== 1) { flush(); continue; } // 注释等: 当作边界
        if (node.classList.contains(NODE_CLASS) || node.classList.contains(PARA_CLASS) || node.matches(PARA_BOUNDARY)) { flush(); continue; }
        if (node.nodeName === 'BR') {
            const prev = lastSolid(group);
            if (prev && prev.nodeName === 'BR') flush(); else group.push(node);
            continue;
        }
        // 含块级元素或空行的子元素(也包括 <font>、<strong> 这类包住多段文字的行内元素)再往里拆;
        // Steam 新版的 role=paragraph 本身就是一段, 不拆(也避免改动 React 管理的节点)
        const isPara = node.getAttribute('role') === 'paragraph';
        if (!isPara && (node.querySelector(BLOCK_SEL) || hasDoubleBr(node))) { flush(); splitParagraphs(node, depth + 1); continue; }
        const inlineImg = node.tagName === 'IMG' && (node.matches('.emoticon,.emoji,[class*=emoticon],[class*=emoji]') || (node.height > 0 && node.height <= 40));
        if (isPara || (BLOCK_TAGS.has(node.tagName) && !inlineImg)) { flush(); continue; }
        group.push(node);
    }
    flush();
    if (depth === 0) splitSeen.set(box, treeSize(box));
}
function paragraphUnits(root, exclude, wrap = true) {
    if (wrap) splitParagraphs(root);
    const out = [];
    for (const el of root.querySelectorAll(LEAF_SEL + ',.' + PARA_CLASS)) {
        if (el.dataset[MARK] || claimed.has(el) || isOwnNode(el) || el.closest(PARA_SKIP)) continue;
        // 含块级子元素或已分好段的容器: 由里面的各段分别翻译
        if (!el.classList.contains(PARA_CLASS) && el.querySelector(BLOCK_SEL + ',.' + PARA_CLASS)) continue;
        const t = el.textContent;
        if (!hasWords(t) || RE_SPOILER_LABEL.test(t)) continue;
        if (exclude && exclude(el)) continue;
        out.push(el);
    }
    return out;
}
// roots: 正文容器的选择器, 或返回容器列表的函数; exclude: 额外不翻译的段落
// wrap: false 时不把零散文字包成段落(React 管理的节点被挪走后, 站点重新渲染会出错), 只翻译现成的段落/标题/列表项
function paragraphSelector(roots, exclude = null, { wrap = true } = {}) {
    const getRoots = typeof roots === 'function' ? roots : () => document.querySelectorAll(roots);
    return () => {
        const out = new Set();
        for (const root of getRoots()) {
            if (isOwnNode(root) || root.closest('[data-' + MARK + ']')) continue; // 整块已经翻译过的容器不再拆
            for (const el of paragraphUnits(root, exclude, wrap)) out.add(el);
        }
        return [...out];
    };
}

// 帖子正文、简介等长文: 容器里有段落/列表/小标题(或用空行分段)时逐段翻译; 只有一段文字时整块翻译
// wrap: false 用于 React 等前端框架渲染的正文: 只翻译现成的段落元素, 不移动站点节点
const hasLooseText = root => Array.from(root.childNodes).some(n => (n.nodeType === 3
    || (n.nodeType === 1 && !BLOCK_TAGS.has(n.tagName) && !n.matches('br,.' + NODE_CLASS) && !n.querySelector(BLOCK_SEL))) && hasWords(n.textContent));
function longTextSelector(css, { wrap = true, exclude = null } = {}) {
    return () => {
        const out = new Set();
        for (const root of document.querySelectorAll(css)) {
            if (root.dataset[MARK] || claimed.has(root) || isOwnNode(root) || (root.parentElement && root.parentElement.closest('[data-' + MARK + ']'))) continue;
            if (wrap && (root.querySelector(BLOCK_SEL) || hasDoubleBr(root))) splitParagraphs(root); // 只有一段的正文不改写 DOM
            // 没有分段, 或(不能包裹时)段落之外还有零散文字: 整块翻译(内部已有译文的不再整块读取)
            const split = !!root.querySelector(BLOCK_SEL + ',.' + PARA_CLASS);
            if (!split || (!wrap && hasLooseText(root))) {
                if (!root.querySelector('[data-' + MARK + ']')) { out.add(root); continue; }
                if (!split) continue; // 段落已部分译过(之后又冒出零散文字)时不再整块翻译, 继续逐段补译
            }
            for (const el of paragraphUnits(root, exclude, false)) out.add(el);
        }
        return [...out];
    };
}
const unionSelector = (...fns) => () => [...new Set(fns.flatMap(f => f()))];

// 列表里的标题(YouTube 首页/搜索/观看页侧栏、创意工坊浏览页、Nexus 模组列表):
// 译文放在标题下方, 自动换行、最多 3 行(超出省略, 完整译文在悬停提示里), 不撑乱卡片布局; 不改原标题的行数限制
// 列表卡片常被站点复用(虚拟列表、换页), 记下原文, 文字变了就撤掉旧译文重新翻译
const listTitleText = e => (e.textContent || '').replace(/\s+/g, ' ').trim();
const listTrans = new WeakMap(); // 标题元素 → 它的译文节点(译文不在标题元素内部)
const listReinserts = new WeakMap(); // 译文被站点删掉后重新插入的次数(最多 3 次, 防止和站点来回拉扯)
function dropListTitle(el) {
    const n = listTrans.get(el);
    if (n) n.remove();
    listTrans.delete(el);
}
// 元素里实际文字的颜色(跳过脚本自己插入的节点): 译文/动画继承到的是外层容器的颜色,
// YouTube 深色模式只给文字本身设了浅色, 外层仍是深色, 不取实际颜色会几乎看不见
function textColorOf(el) {
    try {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) if (n.textContent.trim() && n.parentElement && !isOwnNode(n.parentElement)) return getComputedStyle(n.parentElement).color;
        return getComputedStyle(el).color;
    } catch (e) { return ''; }
}
function listTitleSelector(sel, filter = null) {
    // cleanOnly: 选项关闭时只做复用检测与清理, 不跑过滤函数、不写属性、不返回元素
    const fn = (cleanOnly = false) => {
        const out = [];
        for (const el of document.querySelectorAll(sel)) {
            if (isOwnNode(el)) continue;
            const text = listTitleText(el);
            if ((el.dataset[MARK] || claimed.has(el)) && el.dataset.translateSrc !== text) { dropListTitle(el); release(el); }
            // 站点只重新渲染了外层, 译文节点被移除而标题没变: 撤销标记重新插入(命中缓存, 不会再发请求)
            const n = listTrans.get(el);
            if (n && !n.isConnected && el.dataset[MARK] && !cleanOnly) {
                const k = (listReinserts.get(el) || 0) + 1;
                if (k <= 3) { listReinserts.set(el, k); dropListTitle(el); release(el); }
            }
            if (cleanOnly) continue;
            if (!text || el.dataset[MARK] || claimed.has(el)) continue;
            if (filter && !filter(el)) continue;
            el.dataset.translateSrc = text;
            out.push(el);
        }
        return out;
    };
    fn.cleanup = true; // 选项关闭时扫描仍调用它来清理复用卡片上的旧译文
    return fn;
}
function listTitleSetter(place) {
    return ({ element, translatorName, text, rawText, rule, option, error }) => {
        if (listTitleText(element) !== String(rawText || '')) return; // 请求期间卡片已被复用成别的内容
        dropListTitle(element);
        const span = document.createElement('span');
        span.className = NODE_CLASS;
        span.dataset[MARK] = 'processed';
        // 之前是单行省略, 侧栏较窄时译文只剩半句; 改为换行, 最多 3 行
        span.style.cssText = 'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-size:0.82em;font-weight:normal;font-style:normal;line-height:1.4;margin-top:0.1em;opacity:0.72;white-space:normal;overflow-wrap:anywhere;max-width:100%';
        const color = textColorOf(element);
        if (color) span.style.color = color;
        if (optionSetting('show_info', rule, option)) span.append(engineBadge(translatorName));
        if (error) {
            span.append('翻译出错（点击重试）');
            span.title = error;
            span.dataset.translateError = '1';
            span.style.cursor = 'pointer';
            span.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); listTrans.delete(element); retryElement(element, span); });
        } else {
            span.append(text || '翻译异常');
            span.title = text || '';
        }
        place(element, span);
        listTrans.set(element, span);
    };
}
// 规则: id 是存储设置用的稳定标识(不要改); site 对应 SITES; label 是同一网站有多条规则时面板里的显示名
// name 用于日志; 面板显示名请改 label
// 各网站的规则在 rules/sites/*.js 里用 rules.push 注册, 构建时按 scripts/build.js 里的顺序拼接
const rules = [];

const twitterOptions = () => [
    opt('tweet', '推文', baseSelector('div[dir="auto"][lang]'), { textSetter: clampFreeSetter }),
    opt('note', '背景信息', baseSelector('div[data-testid=birdwatch-pivot]>div[dir=ltr]'), { textSetter: clampFreeSetter }),
];

rules.push(
    {
        id: 'twitter', site: 'x', name: '推特通用', label: 'twitter.com',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*twitter\.com(\/|$)/,
        options: twitterOptions(),
    },
    {
        id: 'x', site: 'x', name: 'x通用', label: 'x.com',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*x\.com(\/|$)/,
        options: twitterOptions(),
    },
);

// YouTube 视频标题: 切换视频时标题元素被复用, 文字变了就撤掉旧译文重新翻译
const ytTitleText = e => { const s = e.querySelector('yt-formatted-string'); return s ? s.textContent.trim() : ''; };
function ytTitleSelector() {
    const out = [];
    for (const h of document.querySelectorAll('ytd-watch-metadata #title h1')) {
        const text = ytTitleText(h);
        if (h.dataset[MARK] && h.dataset.translateSrc !== text) {
            for (const n of h.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove();
            release(h);
        }
        if (text && !h.dataset[MARK] && !claimed.has(h)) { h.dataset.translateSrc = text; out.push(h); }
    }
    return out;
}
function ytTitleSetter(options) {
    // 请求期间已切到别的视频: 丢弃旧译文, 由下次扫描按新标题重新翻译
    if (ytTitleText(options.element) !== String(options.rawText || '').trim()) return;
    for (const n of options.element.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove(); // 少数重试路径下同一标题可能收到两次结果
    baseTextSetter(options);
}

// YouTube: 新版卡片(yt-lockup-view-model)取 h3; 搜索结果/旧版卡片取 #video-title, 译文放在所在 h3 之后;
// h3 外层是横向 flex(搜索结果的 #title-wrapper 里标题和菜单按钮并排)时放到外层之后, 否则译文会挤到标题右边
const YT_LIST_TITLES = 'yt-lockup-view-model h3,ytd-video-renderer #video-title,ytd-compact-video-renderer #video-title,ytd-rich-grid-media #video-title,ytd-grid-video-renderer #video-title';
function ytListPlace(el, span) {
    let host = el.tagName === 'H3' ? el : el.closest('h3') || el;
    const p = host.parentElement;
    if (p) {
        const cs = getComputedStyle(p);
        if (/flex/.test(cs.display) && !cs.flexDirection.startsWith('column')) host = p;
    }
    host.after(span);
}

rules.push(
    {
        // 直播聊天: 独立页面或观看页里的聊天 iframe(/live_chat、/live_chat_replay)
        id: 'yt-livechat', site: 'youtube', name: 'youtube 直播聊天', label: '直播聊天',
        matcher: /^https:\/\/www\.youtube\.com\/live_chat/,
        options: [
            opt('chat', '聊天内容', baseSelector('yt-live-chat-text-message-renderer #message,yt-live-chat-paid-message-renderer #message'), { compact: true, chat: true }),
        ],
    },
    {
        // 必须放在桌面版通用规则之前: 通用规则也匹配 /shorts
        id: 'yt-shorts', site: 'youtube', name: 'youtube 短视频', label: 'Shorts 短视频',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/shorts/,
        options: [
            opt('comments', '评论区', baseSelector('#comment-content #content-text,.comment-content .comment-text,#content>#content-text'), { textSetter: expandSetter }),
        ],
    },
    {
        id: 'yt-community', site: 'youtube', name: 'youtube 社区', label: '社区帖子',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/(.*?\/(community|posts)(\/|\?|$)|post\/)/,
        options: [
            opt('comments', '评论区', baseSelector('#post #content #content-text,#comment #content #content-text,#replies #content #content-text'), { textSetter: expandSetter }),
        ],
    },
    {
        // 首页、频道、订阅、搜索与观看页都用这条规则(列表标题到处都有); 社区帖子见上一条
        id: 'yt-desktop', site: 'youtube', name: 'youtube pc通用', label: '桌面版',
        matcher: /^https:\/\/www\.youtube\.com\/(?!embed\/)/, // 其他网站嵌入的播放器不处理
        options: [
            opt('title', '视频标题', ytTitleSelector, { textGetter: ytTitleText, textSetter: ytTitleSetter, ...TITLE, small: true }),
            listTitleOpt('list-titles', '列表与侧栏标题', listTitleSelector(YT_LIST_TITLES), ytListPlace),
            opt('comments', '评论区', baseSelector('#content>#content-text'), { textSetter: expandSetter }),
            opt('description', '视频简介', baseSelector('#expanded>.ytd-text-inline-expander>.yt-core-attributed-string,#description-inline-expander #expanded>yt-attributed-string>.ytAttributedStringHost'), { textSetter: expandSetter, noReplace: true }),
        ],
    },
    {
        // 移动版(m.youtube.com): 首页/搜索/观看页都用这条规则; Shorts 与社区帖子见前面的规则
        // 标题是单行省略的 h2、列表标题是卡片里的 h3, 都按列表标题处理: 译文另起一行放在标题之后, 切换视频后自动换成新标题的译文
        id: 'yt-mobile', site: 'youtube', name: 'youtube mobile通用', label: '移动版',
        matcher: /^https:\/\/m\.youtube\.com\/(?!embed\/)/,
        options: [
            listTitleOpt('title', '视频标题', listTitleSelector('h2.ytVideoMetadataViewModelTitle'), (el, span) => el.after(span)),
            listTitleOpt('list-titles', '列表标题', listTitleSelector('h3.media-item-headline'), (el, span) => el.after(span)),
            opt('comments', '评论区', baseSelector('p.YtmCommentRendererText,.comment-text.user-text')),
            opt('description', '视频简介', longTextSelector('ytm-expandable-video-description-body-renderer .ytAttributedStringWhiteSpacePreWrap,.slim-video-metadata-description', { wrap: false })),
        ],
    },
);

// 延迟到下一轮事件循环插入(等站点自身渲染完成); 异步回调中的异常需要单独捕获
const deferredSetter = options => setTimeout(() => {
    if (!options.element.isConnected) return;
    try { baseTextSetter(options); } catch (err) { console.warn('[Glossa] 插入译文失败', err); }
}, 0);

rules.push(
    {
        id: 'facebook', site: 'facebook', name: 'facebook通用',
        matcher: /^https:\/\/www\.facebook\.com\/.+/,
        options: [
            opt('posts', '帖子内容', baseSelector('div[data-ad-comet-preview=message],div[role=article] div[id]'), { textSetter: deferredSetter }),
            opt('comments', '评论区', baseSelector('div[role=article] div>span[dir=auto][lang]'), { textSetter: deferredSetter }),
        ],
    },
);

rules.push(
    {
        id: 'reddit-old', site: 'reddit', name: 'reddit旧版', label: '旧版 old.reddit',
        matcher: /^https:\/\/old\.reddit\.com(\/|$)/,
        options: [
            opt('title', '帖子标题', baseSelector('.thing.link p.title'), { textGetter: firstLinkText('a.title'), ...TITLE }),
            opt('body', '帖子内容', longTextSelector('.thing.link .usertext-body > div.md')),
            opt('comments', '评论区', longTextSelector('.thing.comment .usertext-body > div.md')),
        ],
    },
    {
        id: 'reddit', site: 'reddit', name: 'reddit通用', label: '新版',
        matcher: /^https:\/\/((www|sh)\.)?reddit\.com(\/|$)/, // old.reddit.com 见上一条规则
        options: [
            // 信息流里标题是链接: 不做替换, 否则点击只会切换原文而无法跳转(与旧版一致)
            opt('title', '帖子标题', baseSelector('*[slot=title][id|=post-title]'), TITLE),
            opt('body', '帖子内容', longTextSelector('div[slot=text-body]>div>div[id*=-post-rtjson-content]', { wrap: false })),
            // 评论外层 #t1_xxx-comment-rtjson-content 包着内层 #t1_xxx-post-rtjson-content, 只取外层避免重复翻译
            opt('comments', '评论区', longTextSelector('div[slot=comment][id$=-comment-rtjson-content]', { wrap: false })),
        ],
    },
);

rules.push(
    {
        id: '5ch', site: '5ch', name: '5ch评论',
        matcher: /^https?:\/\/([a-zA-Z0-9-]+\.)*5ch\.(net|io)\/.*/,
        options: [
            opt('title', '标题', baseSelector('#threadtitle,.thread_title'), { compact: true, title: true }),
            opt('body', '内容', baseSelector('.threadview_response_body,.post>.post-content')),
        ],
    },
);

rules.push(
    {
        id: 'discord', site: 'discord', name: 'discord聊天',
        matcher: /^https:\/\/((ptb|canary)\.)?discord\.com\/.+/,
        options: [
            opt('chat', '聊天内容', baseSelector('div[class*=messageContent]')),
        ],
    },
);

rules.push(
    {
        id: 'telegram-new', site: 'telegram', name: 'telegram聊天新', label: '新版网页',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/(a|z)\//,
        options: [
            opt('chat', '聊天内容', baseSelector('p.text-content[dir=auto],div.text-content'), {
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className).map(item => (item.nodeName === 'BR' ? '\n' : item.textContent)).join(''),
            }),
        ],
    },
    {
        id: 'telegram-legacy', site: 'telegram', name: 'telegram聊天', label: '旧版网页',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/.+/,
        options: [
            opt('chat', '聊天内容', baseSelector('div.message[dir=auto],div.im_message_text'), {
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className || item.className === 'translatable-message').map(item => item.nodeValue || item.innerText || '').join(' '),
            }),
        ],
    },
);

rules.push(
    {
        id: 'quora', site: 'quora', name: 'quora通用',
        matcher: /^https:\/\/www\.quora\.com/,
        options: [
            opt('title', '标题', baseSelector('.puppeteer_test_question_title>span>span'), {
                title: true,
                textSetter: options => {
                    const host = options.element.parentNode && options.element.parentNode.parentNode;
                    unclamp(host);
                    baseTextSetter(options);
                },
            }),
            opt('body', '帖子内容', longTextSelector('div.q-text>span>span.q-box:has(p.q-text),div.q-box>div.q-box>div.q-text>span.q-box:has(p.q-text)', { wrap: false })),
        ],
    },
);

rules.push(
    {
        id: 'tiktok', site: 'tiktok', name: 'tiktok评论',
        matcher: /^https:\/\/www\.tiktok\.com/,
        options: [
            opt('comments', '评论区', baseSelector('p[data-e2e|=comment-level]')),
        ],
    },
);

rules.push(
    {
        id: 'instagram', site: 'instagram', name: 'instagram评论',
        matcher: /^https:\/\/www\.instagram\.com/,
        options: [
            opt('comments', '评论区', baseSelector('li>div>div>div>div>span[dir=auto]')),
        ],
    },
);

rules.push(
    {
        id: 'threads', site: 'threads', name: 'threads',
        matcher: /^https:\/\/www\.threads\.(net|com)/,
        options: [
            opt('posts', '帖子', baseSelector('div[data-pressable-container=true][data-interactive-id]>div>div:last-child>div>div:has(span[dir=auto]):not(:has(div[role=button]))')),
        ],
    },
);

const githubParagraphFilter = items => items.filter(i => {
    const names = [...new Set([...i.childNodes].map(n => n.nodeName))];
    return names.length > 1 || (names.length === 1 && names[0] === '#text');
});

// GitHub: 按段落/列表项/小标题/表格单元格翻译; 跳过编辑框预览等用户自己正在写的内容
// 表格单元格: 排除内嵌代码片段/建议修改(td.blob-code、td.blob-num)
const GH_BLOCKS = ':is(p, li:not(:has(p, ul, ol)), h1, h2, h3, h4, h5, h6, th:not(:has(p, ul, ol, pre)), td:not(.blob-code, .blob-num):not(:has(p, ul, ol, pre)))';
const GH_SKIP = 'form, .preview-content, .js-preview-body, table.highlight, .blob-wrapper, .js-suggested-changes-blob';
const githubFilter = items => githubParagraphFilter(items).filter(i => !i.closest(GH_SKIP));

// 只保留最外层: 容器与其内部元素都命中时只翻译容器, 且祖先已处理过的不再重复翻译
const outermost = items => items.filter(i =>
    !(i.parentElement && i.parentElement.closest('[data-' + MARK + ']')) && !items.some(o => o !== i && o.contains(i)));

// 提交说明正文: git 习惯硬换行(通常 72 列), 逐行翻译会把一句话拆碎; 先把同一段/同一条目里的折行拼回一句
// - 列表项: 段首、上一条也是列表项、或上一行以冒号结尾时才另起一条(避免「width\n- padding」这类续行被误拆), 保留嵌套缩进
// - 原样单独成行(不拼接、保留缩进): 比列表内容列多缩进 4 格以上的代码、$ 命令、> 引用、| 表格行、代码围栏、多处空格对齐的文本
// - 尾注(Signed-off-by、Cc、Fixes #12、BREAKING CHANGE 等): 从第一条起, 本段其余各行各自成行
const RE_COMMIT_ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+/;
const RE_COMMIT_KEEP = /^(?:>|\$\s|\||```)|[^\s.!?] {2,}\S.*[^\s.!?] {2,}\S/;
const RE_COMMIT_TRAILER = /^(?:[A-Z][A-Za-z]*(?:-[A-Za-z]+)+|Cc|Link|Bug|Fixes|Closes|Resolves|Refs?|BREAKING[ -]CHANGE):\s|^(?:Fixes|Closes|Resolves)\s+#\d+/;
const RE_CJK = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
function commitBodyText(e) {
    const out = [];
    let cur = null, prev = '', itemCol = 0, inList = false, inTrailers = false;
    const flush = () => { if (cur !== null) out.push(cur); cur = null; };
    for (const raw0 of baseTextGetter(e).replace(/\r/g, '').split('\n')) {
        const raw = raw0.replace(/\t/g, '    ').replace(/\s+$/, '');
        const line = raw.trim();
        if (!line) { flush(); out.push(''); prev = ''; itemCol = 0; inList = false; inTrailers = false; continue; }
        const indent = raw.length - raw.trimStart().length;
        const item = RE_COMMIT_ITEM.exec(raw);
        if (indent >= itemCol + 4 || RE_COMMIT_KEEP.test(line)) { flush(); out.push(raw); }
        else if (inTrailers || RE_COMMIT_TRAILER.test(line)) { flush(); out.push(line); inTrailers = true; }
        else if (item && (cur === null || inList || /[:：]$/.test(prev))) { flush(); cur = item[1] + line; itemCol = item[0].length; inList = true; }
        else if (cur === null) cur = line;
        else cur += (RE_CJK.test(cur.slice(-1)) && RE_CJK.test(line[0]) ? '' : ' ') + line; // 中日韩文字之间不加空格
        prev = line;
    }
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, ''); // 开头不用 trim: 首行是代码时要保留缩进
}
// 原文是 12px 等宽小字, 译文改用正文字体和 13px, 更易读
function commitBodySetter(options) {
    const span = baseTextSetter(options);
    if (span && span.style) {
        span.style.fontFamily = 'var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)';
        span.style.fontSize = '13px';
    }
    return span;
}
// 类名是 CSS Modules 生成的 commitMessageContainer__<哈希>, 按前缀锚定, 不做子串匹配
const GH_COMMIT = ':is([class^=commitMessageContainer_],[class*=" commitMessageContainer_"])';
// 提交列表(/commits、PR 的 Commits 页)的每一行; 展开后的说明与详情页是同一个组件
const GH_COMMIT_ROW = 'li[data-testid=commit-row-item]';
// 仓库首页「最新提交」点开详情后的说明; 同一 testid 也用在首页标题行和窄屏的标题上, 这两处空间不够, 不翻译
const GH_HOME_DESC = '[data-testid=latest-commit-html]';
const ghCommitBodyFilter = items => items.filter(i => !i.matches(GH_HOME_DESC) || !i.closest('[data-testid=latest-commit], .d-sm-none'));
// 提交列表标题的译文: h4 后面同一行还有徽章和「显示说明」按钮, 译文放在标题容器末尾, 不把按钮挤到下一行
const ghCommitListPlace = (el, span) => (el.closest('[data-listview-item-title-container]') || el.parentElement).append(span);

rules.push(
    {
        // 新版 Issue(React)、PR、Discussion、README 与 .md 文档、提交详情页的提交说明; 旧版 task-lists 表格结构已不再使用
        id: 'github', site: 'github', name: 'github',
        matcher: /^https:\/\/github\.com\//,
        options: [
            // Issue: bdi.markdown-title; Discussion: h1 .js-issue-title; PR(新版): h1 内类名带 markdownTitle__ 哈希后缀
            opt('title', '标题', baseSelector('bdi.markdown-title[data-testid=issue-title],h1 .markdown-title,h1 [class*=markdownTitle]', outermost), TITLE),
            opt('body', '正文与评论', baseSelector(`.markdown-body:not(article) ${GH_BLOCKS}`, githubFilter)),
            opt('docs', 'README与文档', baseSelector(`article.markdown-body ${GH_BLOCKS}`, githubFilter)),
            // 提交详情页(/commit/<sha>): 标题在 span.f5 里, 正文是 pre-wrap 纯文本 span.extended-commit-description-container
            opt('commit-title', '提交标题', baseSelector(`${GH_COMMIT} > span.f5`), TITLE),
            // 说明里常有代码/命令/尾注, 始终保留原文(不做替换); 详情页、提交列表里展开的说明、仓库首页最新提交的详情都算
            opt('commit-body', '提交说明', baseSelector(`${GH_COMMIT} .extended-commit-description-container,${GH_COMMIT_ROW} .extended-commit-description-container,${GH_HOME_DESC}`, ghCommitBodyFilter), { textGetter: commitBodyText, textSetter: commitBodySetter, noReplace: true }),
            // 提交列表的标题: h4 是行内元素且超出省略, 译文放在 h4 下方; 列表行会被复用, 走列表标题的复用检测
            listTitleOpt('commit-list-title', '提交列表标题', listTitleSelector(`${GH_COMMIT_ROW} h4`), ghCommitListPlace),
            // Trending(/trending): 每个仓库卡片里的一句介绍
            opt('trending', 'Trending 仓库介绍', baseSelector('article.Box-row > p.col-9')),
        ],
    },
);

rules.push(
    {
        id: 'bsky', site: 'bsky', name: 'bsky',
        matcher: /^https:\/\/bsky\.app/,
        options: [
            opt('feed', '主页帖子', baseSelector('div[dir=auto][data-testid=postText]')),
            opt('thread', '内容帖子与回复', baseSelector('div[data-testid^="postThreadItem-by"] div[dir=auto][data-word-wrap]')),
        ],
    },
);

rules.push(
    {
        id: 'hn', site: 'hn', name: 'hacker news',
        matcher: /^https:\/\/news\.ycombinator\.com\//,
        options: [
            opt('title', '标题', baseSelector('span.titleline'), { textGetter: firstLinkText(':scope > a'), ...TITLE }),
            opt('body', '正文', longTextSelector('.toptext')),
            opt('comments', '评论', longTextSelector('.commtext')),
        ],
    },
);

rules.push(
    {
        id: 'twitch', site: 'twitch', name: 'twitch聊天',
        matcher: /^https:\/\/(www\.|m\.)?twitch\.tv\//,
        options: [
            opt('chat', '聊天内容', baseSelector('[data-a-target="chat-line-message-body"]'), { compact: true, chat: true }),
        ],
    },
);

// Steam 新版活动详情/新闻(React 渲染, 类名是哈希): role=paragraph 段落和 BB_ 开头的小标题/格式类所在的最外层容器就是正文
function steamEventBodies(scopeSel) {
    return () => {
        const set = new Set();
        for (const scope of document.querySelectorAll(scopeSel)) {
            for (const el of scope.querySelectorAll('[role=paragraph],[class*="BB_"]')) {
                if (el.parentElement && !isOwnNode(el)) set.add(el.parentElement);
            }
        }
        const list = [...set];
        return list.filter(r => !list.some(o => o !== r && o.contains(r)));
    };
}
// 活动标题是只含文字的 a[role=button](「点赞」「分享」等按钮里还有图标); 标题旁的灰色摘要是同级的纯文字 div
// 只取与正文同在一个活动容器里的按钮(往上 6 层内能找到正文), 新闻页的「加载更多」、筛选标签等不算
// 日期行: Mon, Dec 9 / December 9, 2026 @ 10:00am / 9 Dec / 9. Dezember 2026 / 2026年12月9日 / 12월 9일 / 2026-12-09
// 日期后只允许跟可选的星期与时间, 不能跟其他文字(避免把「12月9日更新：…」之类的标题当成日期)
const RE_DATE_LINE = (() => {
    const ampm = String.raw`(?:\s*[aApP]\.?[mM]\.?)?`;
    const tz = String.raw`(?:\s*\p{Lu}{2,5}(?:[+-]\d{1,2}(?::?\d{2})?)?)?`;
    const enTime = String.raw`(?:(?:\s*@\s*\d{1,2}(?::\d{2})?|,?\s+\d{1,2}:\d{2})${ampm}${tz})?`;
    const bareTime = String.raw`\d{1,2}(?::\d{2})?${ampm}${tz}`;
    const cjkTime = String.raw`(?:\s*(?:上午|下午|午前|午後|오전|오후)?\s*\d{1,2}:\d{2}(?::\d{2})?${ampm}${tz})?`;
    const weekday = String.raw`(?:\s*[(（]?(?:(?:周|星期)[一二三四五六日天]|[月火水木金土日](?:曜日?)?|[월화수목금토일](?:요일)?)[)）]?)?`;
    const enDate = String.raw`(?:\p{L}{2,9}\.?,?\s+)?(?:\p{L}{3,9}\.?\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}\.?\s+\p{L}{3,9}\.?(?:\s+\d{4})?)`;
    // 活动时间段: Dec 9 @ 10:00am - Dec 16 @ 10:00am PST / Dec 9 @ 10:00am - 12:00pm
    const enRange = String.raw`(?:\s*[-–—~～]\s*(?:${enDate}${enTime}|${bareTime}))?`;
    const numDate = String.raw`(?:\d{4}\s*[年년]\s*)?\d{1,2}\s*[月월]\s*\d{1,2}\s*[日일]|\d{4}[./-]\d{1,2}[./-]\d{1,2}`;
    const re = new RegExp(`^(?:${enDate}${enTime}${enRange}|(?:${numDate})${weekday}${cjkTime})$`, 'u');
    // 日期行不会很长; 先合并空白, 避免长空白串上的多余回溯
    return { test: s => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length <= 80 && re.test(t); } };
})();
// 栏目标题行: 「XX 的更多活动」(.EventSectionTitle) 与同一行的「查看全部」按钮
const isSectionHeader = a => !!(a.parentElement && a.parentElement.querySelector(':scope > .EventSectionTitle'));
function nearEventBody(a) {
    let p = a.parentElement;
    for (let i = 0; i < 6 && p; i++, p = p.parentElement) if (p.querySelector('[role=paragraph],[class*="BB_"]')) return true;
    return false;
}
function steamEventTitles(scopeSel) {
    const textOnly = el => !el.querySelector(':scope > :not(.' + NODE_CLASS + ')');
    return () => {
        const out = new Set();
        for (const scope of document.querySelectorAll(scopeSel)) {
            for (const a of scope.querySelectorAll('a[role=button]')) {
                if (ownTextOf(a).length < 4 || !textOnly(a) || a.closest('#global_header,.responsive_header,#footer') || !nearEventBody(a) || isSectionHeader(a)) continue;
                const subs = Array.from(a.parentElement ? a.parentElement.children : [])
                    .filter(d => d !== a && d.tagName === 'DIV' && ownTextOf(d).length >= 20 && textOnly(d) && !RE_DATE_LINE.test(ownTextOf(d)));
                for (const el of [a, ...subs]) if (!el.dataset[MARK] && !claimed.has(el) && !isOwnNode(el)) out.add(el);
            }
        }
        return [...out];
    };
}
const STEAM_MODAL = '.FullModalOverlay .ModalOverlayContent.active';
// 请求期间标题被原地改成另一篇: 丢弃旧译文, 由下次扫描按新标题重新翻译
function steamTitleSetter(options) {
    const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (norm(ownTextOf(options.element)) !== norm(options.rawText)) return;
    baseTextSetter(options);
}
function steamNewsPageTitle() {
    const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const free = el => !el.dataset[MARK] && !claimed.has(el) && !isOwnNode(el);
    const clear = el => { for (const n of el.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove(); release(el); };
    let found = null, missUrl = '', missSince = 0;
    return () => {
        if (!/\/news\/app\/\d+\/view\//.test(location.pathname)) { missUrl = ''; return []; } // 离开新闻页: 回来时重新计时
        // 网页标题是「游戏名 - 新闻标题 - Steam 新闻」; 游戏名本身可能带「 - 」, 所以把每个后缀都当候选
        const parts = document.title.split(' - ');
        if (parts.length > 2 && /steam/i.test(parts[parts.length - 1])) parts.pop();
        const wants = new Set();
        for (let k = 1; k < parts.length; k++) { const w = norm(parts.slice(k).join(' - ')); if (w.length >= 4) wants.add(w); }
        if (!wants.size) return [];
        // 已找到: 只比较文字(不比较网址, 改 hash/query 不重译), 不再遍历整页
        if (found && found.isConnected) {
            const cur = norm(ownTextOf(found));
            if (wants.has(cur)) {
                if (found.dataset[MARK] && found.dataset.translateSrc !== cur) clear(found); // 节点被原地改成另一篇的标题: 旧译文作废
                found.dataset.translateSrc = cur;
                return free(found) ? [found] : []; // 被撤销标记(冷却、关闭后重开)时重新交给扫描器
            }
            if (found.dataset[MARK]) clear(found); // 站内跳到另一篇: 清掉上一篇的译文再重新找
        }
        if (found) { missUrl = location.href; missSince = Date.now(); } // 已找到的标题失效(重渲染、站内跳转): 重新计时查找
        found = null;
        // 找不到时最多找 20 秒(页面加载期间), 之后同一页面不再遍历整页
        if (missUrl !== location.href) { missUrl = location.href; missSince = Date.now(); }
        if (Date.now() - missSince > 20000) return [];
        const bodies = steamEventBodies('body')(); // 正文里的小标题(如「Patch Notes」)不算
        let best = null, bestLen = 0;
        for (const el of document.querySelectorAll('div')) {
            if (el.querySelector(':scope > :not(.' + NODE_CLASS + ')')) continue; // 只要纯文字 div
            const t = norm(ownTextOf(el));
            if (t.length <= bestLen || !wants.has(t)) continue;
            if (!el.getClientRects().length || el.closest('.OtherEventsCtn,#global_header,.responsive_header,#footer')) continue; // 跳过隐藏副本
            if (bodies.some(b => b.contains(el))) continue;
            best = el; bestLen = t.length;
        }
        if (!best) return [];
        found = best;
        best.dataset.translateSrc = norm(ownTextOf(best));
        return free(best) ? [best] : [];
    };
}


// Steam 评测里的「评测者的 PC 配置」(系统/CPU/显卡/内存)不翻译:
// 配置块以「Reviewer's PC Specs:」「评测者的 PC 配置：」小标题开头, 各行带 RAM/VRAM 容量
// 配置行必须短且以「RAM: 16 GB」这类容量结尾, 正文里顺带提到配置的评测仍要翻译
const RE_SPECS_HEAD = /\bPC\b[^:：]{0,20}[:：]\s*$|配置\s*[:：]\s*$/i;
const RE_SPECS_LINE = /(\bV?RAM|内存|显存)\s*[:：]\s*\d+(\.\d+)?\s*[KMGT]i?B\s*$/i;
function isSteamSpecs(el) {
    const t = ownTextOf(el);
    if (t.length < 120 && RE_SPECS_LINE.test(t)) return true;
    const head = el.parentElement && el.parentElement.firstElementChild;
    if (!head || head === el) return false;
    const h = (head.textContent || '').trim();
    return h.length < 40 && RE_SPECS_HEAD.test(h);
}

// 创意工坊标题: 标题栏是固定高度, 译文另起一行时撑开标题栏, 避免和下面的内容重叠
function workshopTitleSetter(options) {
    baseTextSetter(options);
    const header = options.element.closest('.workshopItemDetailsHeader');
    if (header) { header.style.setProperty('height', 'auto'); header.style.setProperty('min-height', '44px'); }
}

// 创意工坊浏览页(新版, 类名混淆): 标题是放在单行省略容器里的物品链接, 译文放在该容器之后(容器固定一行高并裁剪);
// 旧版 .workshopItemTitle 由「创意工坊标题」处理
const ellipsisMemo = new WeakMap(); // 每次扫描都会检查所有未处理的物品链接, 缓存 getComputedStyle 的结果
function isEllipsisBox(p) {
    const v = ellipsisMemo.get(p);
    if (v === true) return true;
    if (v && Date.now() - v < 3000) return false;
    const r = getComputedStyle(p).textOverflow === 'ellipsis';
    ellipsisMemo.set(p, r ? true : Date.now());
    return r;
}
const workshopListFilter = el => /\/workshop/.test(location.pathname) && !el.querySelector('img,.workshopItemTitle')
    && !!el.parentElement && isEllipsisBox(el.parentElement);

rules.push(
    {
        id: 'steam-store', site: 'steam', name: 'steam商店评测', label: '商店',
        matcher: /^https:\/\/store\.steampowered\.com\/app\//,
        options: [
            opt('snippet', '简介', baseSelector('.game_description_snippet')),
            // 按段落/列表项/小标题逐段翻译, 老游戏用 <br> 排版的纯文本按空行分段; 另含抢先体验说明; 开头的「About This Game」不翻译
            opt('about', '关于此游戏', paragraphSelector('#game_area_description,#devnotes_expander', el => el.matches('#game_area_description > h2:first-child'))),
            // 活动卡片整体是链接: 只取标题与摘要(div), 日期(span)和 NEWS 标签不翻译
            opt('events', '近期活动与公告', textBlockSelector('[data-featuretarget="events-row"] a.OtherEvents_EventCtn', { minLen: 6, tags: 'div', allowLinks: true, visibleOnly: true }), { compact: true, noReplace: true }),
            // 新版评测卡片整体是 [role=button]: 只取卡片内文字, 卡片外的「显示 N 篇符合筛选条件的评测」和筛选说明不取
            // 评测者的 PC 配置不翻译
            opt('reviews', '用户评测', textBlockSelector('[data-featuretarget="appreviews"]', { minLen: 40, inside: '[role=button]', exclude: isSteamSpecs }, '.review_box .content')),
            // 点开活动卡片后的详情弹窗(可上下滚动浏览多条活动): 标题、摘要、正文逐段翻译
            opt('event-title', '活动详情标题', steamEventTitles(STEAM_MODAL), TITLE),
            opt('event-body', '活动详情', paragraphSelector(steamEventBodies(STEAM_MODAL), null, { wrap: false }), { noReplace: true }),
        ],
    },
    {
        // 「查看所有更新」的新闻页与单篇新闻页: 结构与活动详情弹窗相同
        id: 'steam-news', site: 'steam', name: 'steam新闻', label: '新闻与公告',
        matcher: /^https:\/\/store\.steampowered\.com\/news\//,
        options: [
            opt('title', '新闻标题', unionSelector(steamEventTitles('body'), steamNewsPageTitle()), { textSetter: steamTitleSetter, ...TITLE }),
            opt('body', '新闻正文', paragraphSelector(steamEventBodies('body'), null, { wrap: false }), { noReplace: true }),
        ],
    },
    {
        id: 'steam-community', site: 'steam', name: 'steam社区', label: '社区（评测 / 创意工坊 / 讨论）',
        matcher: /^https:\/\/steamcommunity\.com\//,
        options: [
            opt('reviews', '用户评测', unionSelector(baseSelector('.apphub_CardTextContent'), longTextSelector('#ReviewText')), { textGetter: steamCardText }),
            opt('workshop-title', '创意工坊标题', baseSelector('.workshopItemTitle'), { textSetter: workshopTitleSetter, ...TITLE, small: true }),
            listTitleOpt('workshop-list', '创意工坊列表标题', listTitleSelector('a[href*="/sharedfiles/filedetails/?id="]', workshopListFilter), (el, span) => el.parentElement.after(span)),
            // 模组描述与指南简介都是 #highlightContent; 指南各小节是 .subSectionDesc
            opt('workshop-desc', '创意工坊描述', paragraphSelector('.workshopItemDescription,#highlightContent,.subSectionDesc')),
            opt('discussion-title', '讨论标题', baseSelector('.forum_op .topic'), { compact: true, title: true }),
            opt('comments', '留言与讨论', unionSelector(longTextSelector('.commentthread_comment_text'), longTextSelector('.forum_op .content'))),
        ],
    },
);

// 模组列表卡片的简介: 原文限 4 行并裁剪, 译文放在简介之后; 外层是 divide-y 容器(子元素之间画分隔线), 去掉译文上方的分隔线, 让它和原文连在一起
// 原文是 12px 小字, 译文与原文同字号(默认的 0.82em 按外层 16px 算会比原文还大)
const nexusSummaryPlace = (el, span) => {
    span.style.borderTopWidth = '0';
    span.style.paddingTop = '0.25em';
    try { span.style.fontSize = getComputedStyle(el).fontSize; } catch (e) { /* 忽略 */ }
    el.after(span);
};

rules.push(
    {
        id: 'nexus-forums', site: 'nexusmods', name: 'nexusmods论坛', label: '论坛',
        matcher: /^https:\/\/forums\.nexusmods\.com\//,
        options: [
            opt('title', '帖子标题', baseSelector('h1.ipsType_pageTitle,h1.ipsTitle'), { compact: true, title: true }),
            opt('body', '帖子内容', paragraphSelector('[data-role="commentContent"]')),
        ],
    },
    {
        id: 'nexus-mods', site: 'nexusmods', name: 'nexusmods', label: '模组页',
        matcher: /^https:\/\/(www\.)?nexusmods\.com\//,
        options: [
            opt('title', '模组标题', baseSelector('#pagetitle > h1'), { ...TITLE, small: true }),
            // 模组列表(新版 data-e2eid, 旧版 .tile-name)
            listTitleOpt('list-titles', '模组列表标题', listTitleSelector('[data-e2eid="mod-tile-title"],.mod-tile .tile-name a'), (el, span) => el.after(span)),
            // 卡片会随翻页、筛选被复用, 沿用列表标题的复用检测; 不受「翻译标题」开关控制
            opt('list-summary', '模组列表简介', listTitleSelector('[data-e2eid="mod-tile-summary"]'), { textGetter: listTitleText, textSetter: listTitleSetter(nexusSummaryPlace), pendingPlace: nexusSummaryPlace, noReplace: true }),
            opt('summary', '模组简介', longTextSelector('.container.tab-description > p')),
            opt('description', '模组描述', paragraphSelector('.mod_description_container')),
            opt('comments', '评论', baseSelector('.comment-content-text')),
        ],
    },
);

const ruleEnabled = rule => Store.on(Store.key.rule(rule));
const optionEnabled = (rule, option) => Store.on(Store.key.opt(rule, option));
// 翻译位置是否生效: 开关开启, 标题类位置还要求「翻译标题」开启
const optionActive = (rule, option) => optionEnabled(rule, option) && !(option.title && !siteSetting('translate_title', rule));
const GetActiveRule = () => rules.find(item => item.matcher.test(document.location.href) && ruleEnabled(item)) || null;

/* ============================ 扫描器(MutationObserver 替代 20ms 轮询) ============================ */

// 与翻译无关的高频变更区域(YouTube 播放器控制栏的进度/时间、悬浮提示), 其中的变更不触发扫描
// 字幕容器每跳一个词都会变, 与翻译无关(不翻译字幕), 不触发扫描
const NOISY_SELECTOR = '.ytp-chrome-bottom,.ytp-tooltip,.ytp-caption-window-container';

function isIgnorableMutation(m) {
    const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (target && (isOwnNode(target) || (target.closest && target.closest(NOISY_SELECTOR)))) return true;
    if (m.type === 'childList' && m.addedNodes.length && !m.removedNodes.length) {
        return Array.from(m.addedNodes).every(n => n.nodeType === 1 && n.classList.contains(NODE_CLASS));
    }
    return false;
}

// 元素是否在当前可视区内: 这些内容优先请求, 可视区外(预加载范围内)的排在后面
function inViewport(el) {
    try { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < (window.innerHeight || 0); } catch (e) { return false; }
}

// 延迟翻译: 元素滚动到可视区附近(上下 800px)才发请求, 省付费额度, 也少触发免费接口限流
const Lazy = {
    MARGIN: '800px 0px',
    io: null,
    jobs: new Map(),
    sweepTimer: null,
    observe(el, job) {
        if (typeof IntersectionObserver !== 'function') { job(); return; }
        if (!this.io) {
            this.io = new IntersectionObserver(entries => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const run = this.jobs.get(entry.target);
                    this.forget(entry.target);
                    if (run) run();
                }
            }, { rootMargin: this.MARGIN });
        }
        this.jobs.set(el, job);
        this.io.observe(el);
        if (!this.sweepTimer) this.sweepTimer = setInterval(() => this.sweep(), 30000);
    },
    forget(el) {
        this.jobs.delete(el);
        if (this.io) this.io.unobserve(el);
    },
    // 被站点移出页面(虚拟列表回收等)的元素: 停止观察并撤销标记, 避免长时间挂着占内存
    sweep() {
        for (const el of [...this.jobs.keys()]) if (!el.isConnected) { this.forget(el); release(el); }
    },
    // 关闭延迟翻译时: 立即执行所有等待中的任务
    flush() {
        for (const [el, run] of [...this.jobs]) { this.forget(el); run(); }
    },
};

// 翻译中的小动画: 请求超过 300ms 才显示(命中缓存时不闪), 三个圆点依次起伏; 用 Web Animations, 不往页面注入样式
// 圆点颜色取元素里实际文字的颜色: 有的网站只给文字本身设颜色, 外层容器仍是默认黑色, 继承 currentColor 在深色背景上会看不见
// 圆点不能太小太淡: 深色背景上 0.32em、最低约 14% 不透明度的圆点几乎看不出来
// 列表标题(YouTube 首页等)限制了行数并隐藏溢出, 圆点插在标题里面会被裁掉: 传入 place 时把圆点另起一行放到译文将出现的位置
const Pending = {
    DELAY: 300,
    show(el, place = null) {
        const p = { node: null, timer: null, anims: [] };
        p.timer = setTimeout(() => {
            p.timer = null;
            if (!el.isConnected) return;
            const node = document.createElement('span');
            node.className = NODE_CLASS;
            node.dataset[MARK] = 'processed';
            node.title = '翻译中…';
            node.style.cssText = place
                ? 'display:flex;align-items:center;gap:0.3em;margin:0.4em 0 0.2em;line-height:1;opacity:0.9;user-select:none;pointer-events:none'
                : 'display:inline-flex;align-items:center;gap:0.25em;margin-left:0.45em;vertical-align:middle;opacity:0.85;user-select:none;pointer-events:none';
            const color = textColorOf(el);
            if (color) node.style.color = color;
            const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
            for (let i = 0; i < 3; i++) {
                const dot = document.createElement('span');
                dot.style.cssText = 'display:inline-block;width:0.4em;height:0.4em;min-width:6px;min-height:6px;border-radius:50%;background:currentColor';
                node.append(dot);
                if (!still && typeof dot.animate === 'function') {
                    p.anims.push(dot.animate([
                        { opacity: 0.35, transform: 'translateY(0)' },
                        { opacity: 1, transform: 'translateY(-0.2em)' },
                        { opacity: 0.35, transform: 'translateY(0)' },
                    ], { duration: 900, delay: i * 150 - 450, iterations: Infinity, easing: 'ease-in-out' }));
                }
            }
            if (place) {
                try { place(el, node); } catch (e) { el.appendChild(node); }
            } else el.appendChild(node);
            p.node = node;
        }, this.DELAY);
        return p;
    },
    hide(p) {
        if (!p) return;
        clearTimeout(p.timer);
        for (const a of p.anims) { try { a.cancel(); } catch (e) { /* 忽略 */ } } // 无限循环的动画要显式取消
        if (p.node) p.node.remove();
    },
};

// 直播聊天限流: 10 秒内最多翻译 30 条; 消息太多时只翻译最新的, 来不及翻译的旧消息直接跳过(已经滚走, 翻译了也看不到), 免得触发免费接口限流
const ChatBudget = {
    WINDOW: 10000,
    MAX: 30,
    stamps: [],
    // items: process() 返回的待翻译项(空消息、无需翻译的已被过滤), 按文档顺序即从旧到新; 命中缓存的(free)不占额度, 也不会被跳过
    // 被跳过的消息有意不再重试: 额度恢复后补翻已滚走的旧消息只会造成突发请求
    pick(items) {
        const now = Date.now();
        this.stamps = this.stamps.filter(t => now - t < this.WINDOW);
        const room = Math.max(0, this.MAX - this.stamps.length);
        const paid = items.filter(it => !it.free);
        const skipped = new Set(paid.slice(0, Math.max(0, paid.length - room)));
        for (const it of skipped) { claimed.add(it.el); it.el.dataset[MARK] = 'skipped'; }
        const keep = items.filter(it => !skipped.has(it));
        for (const it of keep) if (!it.free) this.stamps.push(now);
        return keep;
    },
};

const Scanner = {
    THROTTLE: 150,
    rule: null,
    url: '',
    timer: null,
    observer: null,
    start() {
        if (this.observer) { this.refreshRule(); return; } // 已启动: 设置变更后再次调用只刷新规则
        this.url = location.href;
        this.rule = GetActiveRule();
        console.log(this.rule ? `[Glossa] 使用【${this.rule.name}】规则，引擎：${Translator.engineName}` : '[Glossa] 当前无匹配规则');
        this.observer = new MutationObserver(mutations => {
            // 无匹配规则, 或本站关闭翻译且没有要清理的列表标题: 不做逐条过滤(重新开启时会补扫)
            if (!this.rule || (!Translator.engine && !this.rule.options.some(o => o.selector.cleanup))) return;
            if (mutations.some(m => !isIgnorableMutation(m))) this.schedule();
        });
        // 不监听 characterData: 文本节点原地改写(计时器等)频率高, 而待翻译内容总是以新增节点出现
        this.observer.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('popstate', () => this.checkUrl());
        setInterval(() => this.checkUrl(), 500); // SPA 路由兜底检测, 开销很小
        this.schedule();
    },
    checkUrl() {
        if (location.href === this.url) return;
        this.url = location.href;
        this.refreshRule('检测到URL变更，');
    },
    refreshRule(reason = '') {
        const next = GetActiveRule();
        if (next !== this.rule) {
            console.log(next ? `[Glossa] ${reason}改为使用【${next.name}】规则` : `[Glossa] ${reason}当前无匹配规则`);
            this.rule = next;
            syncEngine(); // 不同网站可能单独指定了引擎
        }
        this.schedule();
    },
    schedule() {
        if (this.timer || !this.rule) return;
        this.timer = setTimeout(() => { this.timer = null; this.scan(); }, this.THROTTLE);
    },
    scan() {
        const rule = this.rule;
        if (!rule) return;
        const live = !!Translator.engine; // 本站关闭翻译时不翻译, 只清理
        for (const option of rule.options) {
            // 选项关闭、「翻译标题」关闭或本站关闭翻译时跳过; 列表标题仍做一次复用检测, 撤掉被复用卡片上已不对应的旧译文
            const on = live && optionActive(rule, option);
            if (!on) {
                if (option.selector.cleanup) { try { option.selector(true); } catch (e) { /* 忽略 */ } }
                continue;
            }
            let elements;
            try { elements = [...new Set(option.selector())]; } catch (err) { console.warn('[Glossa] 选择器出错', option.name, err); continue; }
            const jobs = [];
            for (const el of elements) { const job = this.process(el, rule, option); if (job) jobs.push(job); }
            // 直播聊天按真正要请求翻译的条数限流
            for (const job of option.chat && jobs.length ? ChatBudget.pick(jobs) : jobs) job.run();
        }
    },
    // 认领元素; 需要翻译时返回 { el, run, free }, 由 scan 决定是否执行(run)
    process(el, rule, option) {
        if (Translator.isDown()) return null; // 冷却中: 先不认领, 冷却结束后重扫时再处理, 不在页面上刷一片报错
        let rawText = '';
        try { rawText = String(option.textGetter(el) || ''); } catch (err) { return null; }
        if (!rawText.trim()) return null; // 内容尚未加载: 不标记, 等下次 DOM 变更再处理
        const text = (siteSetting('remove_url', rule) ? urlFilter(rawText) : rawText).trim();
        claimed.add(el);
        el.dataset[MARK] = 'processed';
        if (!text || shouldSkip(text, rule)) return null; // 去掉链接后为空(纯链接帖)也标记, 避免反复读取
        const job = () => this.translateElement(el, rule, option, text, rawText);
        const run = () => {
            // 默认等元素滚动到可视区附近再请求翻译; eager 选项不等待; 直播聊天已按额度限流, 立即翻译(否则视口外的消息会白占额度)
            if (option.eager || option.chat || !siteSetting('lazy_translate', rule)) job();
            else Lazy.observe(el, job);
        };
        const free = !!option.chat && Cache.get(Cache.key(cacheName(Translator.engineName), text)) != null;
        return { el, run, free };
    },
    translateElement(el, rule, option, text, rawText) {
        if (!el.isConnected) { release(el); return; }
        // 等待期间翻译被关闭、规则或选项被关掉、进入冷却, 或元素被站点复用成别的内容: 撤销标记, 交给之后的扫描重新处理
        let current = rawText;
        try { current = String(option.textGetter(el) || ''); } catch (e) { /* 读取失败时沿用认领时的文本 */ }
        const enabled = optionActive(rule, option);
        if (!Translator.engine || this.rule !== rule || !enabled || Translator.isDown() || current !== rawText) { release(el); return; }
        const params = { element: el, translatorName: Translator.engineName, rawText, rule, option };
        // 请求较慢时在原文后显示「翻译中」小动画; eager / noPending 选项不显示; pendingPlace 指定动画插入的位置(列表标题放在标题下方)
        const pending = option.eager || option.noPending ? null : Pending.show(el, option.pendingPlace || null);
        const settle = () => Pending.hide(pending);
        // 成功/失败分开处理: 插入译文时的异常不能被当成翻译失败(否则会重复插入一段报错)
        Translator.translate(text, inViewport(el)).then(result => {
            settle(); // 先移除动画, 替换模式下才不会把它当成原文保存
            if (!el.isConnected) return;
            if (!Translator.engine) { release(el); return; } // 请求途中翻译被关闭: 不再插入译文
            params.text = result.text;
            params.translatorName = result.engine; // 显示实际完成翻译的引擎
            try { option.textSetter(params); } catch (err) { console.warn('[Glossa] 插入译文失败', err); }
        }, err => {
            settle();
            if (!el.isConnected) return;
            // 冷却或关闭翻译导致的失败: 静默撤销标记, 冷却结束后自动重试; 每个元素最多静默 2 次, 之后才显示报错
            const tries = silentRetries.get(el) || 0;
            if (!Translator.engine || (err && err.cooldown && tries < 2)) {
                if (err && err.cooldown) silentRetries.set(el, tries + 1);
                release(el);
                return;
            }
            console.warn('[Glossa] 翻译失败', err);
            params.error = (err && err.message) || '未知错误';
            params.translatorName = (err && err.engine) || 'Glossa'; // 冷却等非单一引擎的错误显示通用名称
            try { option.textSetter(params); } catch (e) { console.warn('[Glossa] 插入错误提示失败', e); }
        });
    },
};

/* ============================ 油猴菜单 ============================ */

function registerMenus() {
    GM_registerMenuCommand('重置悬浮球位置', () => {
        Store.set('position_top', '9px');
        Store.set('position_right', '9px');
        Store.set('position_dock', '');
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('隐藏/显示悬浮球', () => {
        Store.set('show_translate_ball', !Store.get('show_translate_ball'));
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('LLM 翻译设置', () => { if (!Panel.ball) initPanel(); if (Panel.openTab) Panel.openTab('global'); });
    GM_registerMenuCommand('清空翻译缓存', () => { Cache.clear(); alert('翻译缓存已清空'); });
}

/* ============================ 控制面板(仅顶层页面, closed Shadow DOM, 不使用 innerHTML) ============================ */

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k in el) el[k] = v;
        else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
}

// 面板样式: 放在 closed Shadow DOM 里, 不受页面样式影响; 跟随系统深色模式
const PANEL_CSS = `
.mask{display:none;position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.35);justify-content:center;align-items:center;visibility:visible;
 font:14px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:left;letter-spacing:normal;text-transform:none;
 white-space:normal;word-spacing:normal;text-shadow:none;direction:ltr;font-style:normal;text-indent:0}
.card{--bg:#fff;--fg:#1f2328;--muted:#656d76;--line:#e5e7eb;--soft:#f4f5f7;--accent:#2563eb;--warn:#c2410c;--bad:#dc2626;--ok:#16a34a;color-scheme:light;
 width:min(400px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);overflow:hidden}
@media (prefers-color-scheme:dark){.card{--bg:#1f2329;--fg:#e6e6e6;--muted:#9aa4af;--line:#353b43;--soft:#2a2f36;--accent:#5b9bff;--warn:#fb923c;color-scheme:dark}}
.head{display:flex;align-items:center;gap:8px;padding:14px 16px 10px}
.title{font-size:16px;font-weight:600;color:inherit;text-decoration:none}
a.title:hover{color:var(--accent);text-decoration:underline;text-underline-offset:3px}
.ver{font-size:12px;color:var(--muted)}
.toast{margin-left:auto;font-size:12px;color:var(--ok);opacity:0;transition:opacity .2s}
.toast.on{opacity:1}
.x{border:0;background:transparent;color:var(--muted);font-size:20px;line-height:1;cursor:pointer;padding:0 2px}
.x:hover{color:var(--fg)}
.status{display:flex;align-items:center;gap:8px;margin:0 16px 10px;padding:7px 10px;border-radius:8px;background:var(--soft);font-size:12px;color:var(--muted)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}
.status[data-state=down]{color:var(--bad)}.status[data-state=down] .dot{background:var(--bad)}
.status[data-state=auto] .dot{background:var(--warn)}
.status[data-state=off] .dot{background:var(--muted)}
.tabs{display:flex;margin:0 16px;border-bottom:1px solid var(--line)}
.tab{flex:1;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;background:transparent;color:var(--muted);padding:8px 0;cursor:pointer;font:inherit}
.tab:hover{color:var(--fg)}
.tab.on{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}
.body{overflow:auto;padding:12px 16px 4px;flex:1}
.page{display:none}.page.on{display:block}
.sec{margin:0 0 14px}
.sec-t{font-size:12px;font-weight:600;color:var(--muted);margin:0 0 4px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:0}
.lbl{flex:1;min-width:0}
.sub{font-size:12px;color:var(--muted)}
select{font:inherit;font-size:13px;color:var(--fg);background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:4px 8px;max-width:200px;cursor:pointer}
.sw{appearance:none;-webkit-appearance:none;width:34px;height:20px;border-radius:10px;background:var(--line);position:relative;cursor:pointer;flex:none;margin:0;transition:background .15s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .15s}
.sw:checked{background:var(--accent)}.sw:checked::after{left:16px}
.seg{display:inline-flex;flex:none;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:3px 9px;cursor:pointer;white-space:nowrap}
.seg button+button{border-left:1px solid var(--line)}
.seg button.on{background:var(--accent);color:#fff}
.opt{border:1px solid var(--line);border-radius:10px;padding:0 10px;margin:0 0 8px}
.opt summary{cursor:pointer;font-size:12px;color:var(--muted);padding:0 0 6px}
.opt details .row{padding:5px 0}
.field{padding:6px 0}
.field>.lbl{font-size:12px;color:var(--muted);margin:0 0 4px}
.field select{max-width:none;min-width:150px}
.inp{box-sizing:border-box;width:100%;font:inherit;font-size:13px;color:var(--fg);background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:5px 8px;outline:none}
.inp:focus,select:focus{border-color:var(--accent);outline:none}
.line{display:flex;align-items:center;gap:8px}
.line>select{flex:1;min-width:0}
.sbtn{flex:none;font:inherit;font-size:12px;padding:4px 10px;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer;white-space:nowrap}
.sbtn:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
.sbtn:disabled{opacity:.5;cursor:default}
.ai .sub{margin-top:3px}
.ai-foot{padding:8px 0 2px}
.ai-st{flex:1;min-width:0;word-break:break-all}
.inp.code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5;resize:vertical;min-height:64px;white-space:pre;overflow:auto;tab-size:2}
.tpl{flex-wrap:wrap;gap:6px;margin-top:6px}
.tpl .sbtn{padding:2px 8px}
.tpl .sbtn.rec{border-color:var(--accent);color:var(--accent)}
.tpl .sbtn.rec::after{content:" · 推荐"}
.combo{position:relative;flex:1;min-width:0}
.ai-menu{display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:3;max-height:232px;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.18);padding:4px}
.ai-menu.on{display:block}
.ai-menu .it{padding:5px 8px;border-radius:6px;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-menu .it.on{background:var(--soft);color:var(--accent)}
.ai-menu .it.cur::after{content:" ✓";color:var(--accent)}
.ai-menu .it b{color:var(--accent);font-weight:700}
.ai-menu .it.custom{color:var(--muted);border-top:1px dashed var(--line);border-radius:0 0 6px 6px}
.ai-menu .it.custom.on{color:var(--accent)}
.ai-menu .none{padding:6px 8px;font-size:12px;color:var(--muted)}
.tip{margin:0 0 8px}
.tree{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.tnode.l1+.tnode.l1{border-top:1px solid var(--line)}
.thead{display:flex;align-items:center;gap:8px;padding:8px 10px}
.thead.fold{cursor:pointer}
.thead.fold:hover{background:var(--soft)}
.caret{flex:none;width:0;height:0;border-left:5px solid var(--muted);border-top:4px solid transparent;border-bottom:4px solid transparent;margin:0 3px 0 2px;transition:transform .15s}
.caret.leaf{border-left-color:transparent}
.tnode.open>.thead>.caret{transform:rotate(90deg)}
.tkids{display:none;position:relative;padding:0 0 4px 16px}
.tnode.open>.tkids{display:block}
.tkids::before{content:"";position:absolute;left:15px;top:0;bottom:10px;border-left:1px solid var(--line)}
.l1>.thead>.lbl{font-weight:600}
.l2>.thead,.l3>.thead{padding:5px 10px}
.l3>.thead>.lbl{font-size:13px}
.cnt{font-size:12px;font-weight:400;color:var(--muted);margin-left:8px}
.badge{display:inline-block;font-size:11px;line-height:16px;padding:0 6px;border-radius:8px;background:var(--accent);color:#fff;margin-left:8px;font-weight:500;vertical-align:1px}
.tnode.dim>.thead>.lbl{opacity:.55}
.tnode.dim>.tkids{opacity:.5}
.sw.sm{width:28px;height:16px;border-radius:8px}.sw.sm::after{width:12px;height:12px}.sw.sm:checked::after{left:14px}
.sw:indeterminate{background:var(--accent);opacity:.55}.sw:indeterminate::after{left:9px}.sw.sm:indeterminate::after{left:8px}
@media (prefers-reduced-motion:reduce){.caret{transition:none}}
.hint{font-size:12px;color:var(--warn);padding:2px 0 6px}
.empty{color:var(--muted);font-size:13px;padding:18px 0;text-align:center}
.foot{display:flex;gap:8px;padding:10px 16px 14px;border-top:1px solid var(--line)}
.btn{flex:1;font:inherit;font-size:13px;padding:6px 0;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.ball{z-index:9999;position:fixed;width:32px;height:32px;box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;
 background:linear-gradient(135deg,#5b9bff,#2563eb);color:#fff;box-shadow:0 2px 8px rgba(37,99,235,.35),inset 0 0 0 1px rgba(255,255,255,.35);
 opacity:.6;transition:opacity .2s,transform .2s;cursor:pointer;user-select:none;touch-action:none;visibility:visible;
 font:600 14px/1 system-ui,sans-serif;white-space:nowrap;letter-spacing:normal;text-shadow:none;text-transform:none;direction:ltr;font-style:normal;text-indent:0}
.ball svg{width:18px;height:18px;display:block;pointer-events:none}
.ball::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid transparent;pointer-events:none}
.ball:hover{opacity:1;transform:scale(1.08)}
.ball[data-state=auto],.ball[data-state=down]{opacity:1}
.ball[data-state=off]{background:linear-gradient(135deg,#a1a1aa,#71717a);box-shadow:0 2px 6px rgba(0,0,0,.2)}
.ball[data-state=auto]::after{border-color:#f59e0b}
.ball[data-state=down]::after{border-color:#ef4444}
.ball[data-dock]{opacity:.28;filter:saturate(.35);box-shadow:none}
.ball[data-dock][data-state=auto],.ball[data-dock][data-state=down]{opacity:.75;filter:none}
.ball[data-dock=right]{transform:translateX(68%) scale(.85)}
.ball[data-dock=left]{transform:translateX(-68%) scale(.85)}
@media (pointer:coarse){.ball[data-dock=right]{transform:translateX(45%) scale(.85)}.ball[data-dock=left]{transform:translateX(-45%) scale(.85)}}
.ball[data-dock]:hover,.ball.dragging{transform:none;opacity:1;filter:none}
@media (prefers-color-scheme:dark){.ball{box-shadow:0 2px 10px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.15)}}
@media (prefers-reduced-motion:reduce){.ball{transition:none}.ball:hover{transform:none}}
`;

// 优先用可构造样式表(不受页面 CSP 的 style-src 限制), 不支持时退回 style 元素
function adoptCss(root, css) {
    try {
        if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function' && CSSStyleSheet.prototype.replaceSync) {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            // Firefox 沙箱里直接赋数组可能抛错, 先尝试 push
            try { root.adoptedStyleSheets.push(sheet); } catch (e) { root.adoptedStyleSheets = [sheet]; }
            return;
        }
    } catch (e) { /* 退回 style 元素 */ }
    const style = document.createElement('style');
    style.textContent = css;
    root.append(style);
}

function initPanel() {
    const host = h('div', { style: 'position:absolute;visibility:hidden;' });
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'closed' });
    adoptCss(shadow, PANEL_CSS);

    const version = (typeof GM_info !== 'undefined' && GM_info && GM_info.script && GM_info.script.version) || '';
    const toast = h('span', { className: 'toast' });
    let flash = null;
    const say = text => {
        toast.textContent = text;
        toast.classList.add('on');
        clearTimeout(flash);
        flash = setTimeout(() => toast.classList.remove('on'), 1500);
    };
    // 设置立即生效(已翻译的内容保持不变, 新内容按新设置处理)
    let popHook = null; // Esc 时先交给它(如收起模型下拉列表), 返回 true 表示已处理, 不关闭面板
    let painters = []; // 三态按钮的「默认·开/关」依赖上一级设置: 设置应用完成后(Settings.apply 末尾)统一重绘
    const applied = () => { Settings.scheduleApply(); say('已应用'); };

    const has = hasValue;
    const sw = (checked, onchange) => h('input', { type: 'checkbox', className: 'sw', checked: !!checked, onchange: e => onchange(e.target.checked) });
    const row = (label, control, sub) => h('div', { className: 'row' },
        h('div', { className: 'lbl' }, label, sub ? h('div', { className: 'sub', textContent: sub }) : null), control);
    const sec = (title, ...children) => h('div', { className: 'sec' }, title ? h('div', { className: 'sec-t', textContent: title }) : null, ...children);
    // 三态: 默认(沿用上一级, 显示其当前值) / 开 / 关
    const tri = (gmKey, inherited, inheritName) => {
        const states = ['', 'true', 'false'];
        const buttons = states.map(s => h('button', {
            type: 'button',
            textContent: s === 'true' ? '开' : s === 'false' ? '关' : '',
            onclick: () => {
                if (s === '') Store.del(gmKey); else Store.set(gmKey, s === 'true');
                paint();
                applied();
            },
        }));
        const paint = () => {
            const v = Store.get(gmKey, null);
            const cur = has(v) ? String(normBool(v) === true) : '';
            buttons[0].textContent = `${inheritName}·${inherited() ? '开' : '关'}`;
            buttons[0].title = `沿用${inheritName}设置`;
            buttons.forEach((b, i) => b.classList.toggle('on', states[i] === cur));
        };
        painters.push(paint);
        paint();
        return h('div', { className: 'seg' }, buttons);
    };
    const engineSelect = (value, onchange, inheritText) => {
        const opts = inheritText ? [h('option', { value: '', textContent: inheritText })] : [];
        for (const n of [...Object.keys(ENGINES), OFF_ENGINE]) opts.push(h('option', { value: n, textContent: engineDisplay(n) }));
        const s = h('select', { onchange: () => onchange(s.value) }, opts);
        s.value = value;
        if (s.value !== value) s.value = inheritText ? '' : DEFAULT_ENGINE;
        return s;
    };
    const keyHint = name => (name === AI_ENGINE && !ENGINES[AI_ENGINE].ready() ? 'LLM 翻译需要先在「全局设置 → LLM 翻译」填写接口地址并选择模型' : '');
    // LLM 翻译: 填好接口地址(和 Key)后自动获取模型列表; 选好模型或改了提供商选项后自动测试连接
    const renderAi = onChange => {
        const st = h('div', { className: 'sub ai-st' });
        const setSt = (text, bad = false) => { st.textContent = text; st.style.color = bad ? 'var(--bad)' : ''; };
        const errText = err => (err && err.message) || String(err);
        const field = (label, control) => h('div', { className: 'field' }, h('div', { className: 'lbl', textContent: label }), control);
        const gmStr = k => String(Store.get(k, '') || '');
        const base = h('input', { className: 'inp', type: 'text', spellcheck: false, placeholder: 'https://api.openai.com/v1', value: gmStr('ai_base') });
        const key = h('input', { className: 'inp', type: 'password', autocomplete: 'new-password', placeholder: 'sk-…（本地模型可留空）', value: gmStr('apikey:ai') });
        const model = h('input', { className: 'inp', type: 'text', spellcheck: false, autocomplete: 'off' });
        const menu = h('div', { className: 'ai-menu' });
        menu.addEventListener('mousedown', e => e.preventDefault()); // 点列表任何位置(含空白处、滚动条)输入框都不失焦
        const combo = h('div', { className: 'combo' }, model, menu);
        // 提供商选项: JSON 原样合并进请求体; 点模板直接填入, 按接口地址和模型名推荐的模板高亮
        const opts = h('textarea', { className: 'inp code', rows: 5, spellcheck: false, placeholder: '{\n  "thinking": { "type": "disabled" }\n}' });
        const optsSub = h('div', { className: 'sub' });
        const tplBtns = AI_TEMPLATES.map(t => h('button', { type: 'button', className: 'sbtn', textContent: t.name, title: aiFmtOpts(t.opts), onclick: () => setOpts(aiFmtOpts(t.opts)) }));
        const tpls = h('div', { className: 'line tpl' }, h('span', { className: 'sub', textContent: '模板' }), tplBtns, h('button', { type: 'button', className: 'sbtn', textContent: '清空', onclick: () => setOpts('') }));
        const warn = h('div', { className: 'hint' });
        // 本机/内网: localhost、单标签主机名、.local、IPv4 私有网段、IPv6 回环/ULA/链路本地
        const isLocalHost = hn => /^localhost$|^[^.:]+$|\.local$/i.test(hn)
            || (/^\d+\.\d+\.\d+\.\d+$/.test(hn) && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hn))
            || /^\[(::1|f[cd][0-9a-f]*:|fe80:)/i.test(hn);
        const updWarn = () => {
            const b = aiBase(base.value);
            let host = '';
            try { host = b ? new URL(b).hostname : ''; } catch (e) { /* 忽略 */ }
            warn.textContent = /^http:/i.test(b) && key.value.trim() && host && !isLocalHost(host) ? '接口地址是 http，API Key 会明文传输，建议改用 https' : '';
            warn.style.display = warn.textContent ? '' : 'none';
        };
        const fetchBtn = h('button', { type: 'button', className: 'sbtn', textContent: '获取模型', onclick: () => fetchModels() });
        const testBtn = h('button', { type: 'button', className: 'sbtn', textContent: '测试', onclick: () => probe() });
        let busy = false, qFetch = false, qProbe = false; // 忙碌时的新操作排队, 结束后补跑(先获取模型, 再测试)
        const setBusy = v => { busy = v; fetchBtn.disabled = v; testBtn.disabled = v; };
        const done = () => {
            setBusy(false);
            const f = qFetch, p = qProbe;
            qFetch = qProbe = false;
            if (f) fetchModels(true).then(() => { if (p) probe(); }); else if (p) probe();
        };
        const changed = () => { Translator.resetFailures(); applied(); if (onChange) onChange(); };
        const savedModels = () => { const v = Store.get('ai_models', null); return Array.isArray(v) ? v : []; };
        let items = [], act = -1;
        const MENU_MAX = 200;
        const fillModels = () => {
            const n = savedModels().length;
            model.placeholder = n ? `输入可搜索 ${n} 个模型（支持模糊匹配）` : '输入模型名，或点「获取模型」';
            if (model.getRootNode().activeElement !== model) model.value = aiCfg().model;
            if (menu.classList.contains('on')) renderMenu();
        };
        const markAct = () => {
            [...menu.children].forEach((el, i) => el.classList.toggle('on', i === act));
            const el = menu.children[act];
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        };
        // 下拉列表: 输入为空或就是当前模型时列出全部; 否则模糊匹配, 末尾一项可直接使用输入的名称
        const renderMenu = () => {
            const q = model.value.trim(), cur = aiCfg().model, all = savedModels();
            const query = q === cur ? '' : q;
            const matched = query ? aiFuzzyFilter(all, query) : all.map(name => ({ name, hits: [] }));
            items = matched.slice(0, MENU_MAX);
            if (query && !all.includes(query)) items.push({ name: query, hits: [], custom: true });
            act = query ? 0 : items.findIndex(it => it.name === cur);
            const rows = items.map(it => {
                const el = h('div', { className: 'it' + (it.custom ? ' custom' : '') + (it.name === cur ? ' cur' : ''), title: it.name });
                if (it.custom) el.textContent = `使用输入的名称「${it.name}」`;
                else {
                    const hits = new Set(it.hits);
                    for (let j = 0; j < it.name.length;) {
                        const hit = hits.has(j);
                        let k = j;
                        while (k < it.name.length && hits.has(k) === hit) k++;
                        const part = it.name.slice(j, k);
                        el.append(hit ? h('b', { textContent: part }) : part);
                        j = k;
                    }
                }
                el.addEventListener('click', () => pick(it.name)); // 用 click 而不是按下: 触屏上滑动列表不会误选
                return el;
            });
            if (!rows.length) rows.push(h('div', { className: 'none', textContent: '还没有模型列表：点「获取模型」，或直接输入模型名后按回车' }));
            if (matched.length > MENU_MAX) rows.push(h('div', { className: 'none', textContent: `还有 ${matched.length - MENU_MAX} 个模型，继续输入以缩小范围` }));
            menu.replaceChildren(...rows);
            menu.classList.add('on');
            markAct();
        };
        // sync: 用已保存的值刷新输入框(正在编辑时不刷新); 平时只校验, 格式不对时下方显示原因
        const fillOpts = (sync = false) => {
            const c = aiCfg();
            if (sync && opts.getRootNode().activeElement !== opts) opts.value = gmStr('ai_opts');
            const rec = aiSuggest(c.base, c.model);
            tplBtns.forEach((b, i) => b.classList.toggle('rec', AI_TEMPLATES[i].id === rec));
            const err = aiParseOpts(opts.value).error;
            optsSub.textContent = err || aiOptsInfo(c);
            optsSub.style.color = err || (c.opts && !aiSendOpts(c)) ? 'var(--bad)' : '';
        };
        const fetchModels = async (quiet = false) => {
            if (busy) { qFetch = true; return; }
            const c = aiCfg();
            if (!c.base) { if (!quiet) setSt('请先填写接口地址', true); return; }
            setBusy(true);
            setSt('正在获取模型列表…');
            try {
                const list = await aiListModels(c);
                if (aiCfg().base !== c.base) return; // 获取期间地址又改了: 丢弃旧地址的结果
                Store.set('ai_models', list);
                fillModels();
                fillOpts();
                setSt(list.length ? `已获取 ${list.length} 个模型${c.model ? '' : '，请选择一个'}` : '接口没有返回模型，可直接在模型框里输入模型名后按回车', !list.length);
            } catch (err) {
                setSt('获取模型失败：' + errText(err) + '。可直接在模型框里输入模型名后按回车', true);
            } finally { done(); }
        };
        const probe = async () => {
            if (busy) { qProbe = true; return; }
            const c = aiCfg();
            if (!c.base || !c.model) { setSt('请先填写接口地址并选择模型', true); return; }
            setBusy(true);
            setSt(`正在测试 ${c.model}…`);
            try {
                const r = await aiProbe(c);
                if (aiCfg().model !== c.model || aiCfg().base !== c.base) return; // 测试期间换了模型或地址: 丢弃旧结果
                fillOpts();
                const thinking = r.think ? `模型仍在思考（${r.think}）` : '未思考';
                const sent = r.rejected ? ' · 接口不接受提供商选项，已不带选项重发' : r.sent ? ' · 已发送 ' + r.sent : '';
                setSt(`连接正常，用时 ${(r.ms / 1000).toFixed(1)} 秒 · ${thinking}${sent} · 测试译文：${r.text.slice(0, 30)}`, !!r.rejected || !!(r.think && aiThinkOpts(c.opts).off));
            } catch (err) {
                setSt('测试失败：' + errText(err), true);
            } finally { done(); }
        };
        const saveConn = () => {
            const b = base.value.trim(), k = key.value.trim();
            if (b === gmStr('ai_base') && k === gmStr('apikey:ai')) return;
            Store.put('ai_base', b);
            Store.put('apikey:ai', k);
            changed();
            if (b) fetchModels(true);
        };
        base.addEventListener('change', saveConn);
        base.addEventListener('input', updWarn);
        key.addEventListener('input', updWarn);
        key.addEventListener('change', saveConn);
        const closeMenu = () => { const open = menu.classList.contains('on'); menu.classList.remove('on'); return open; };
        const commit = v => {
            v = String(v || '').trim();
            if (v === aiCfg().model) return;
            Store.put('ai_model', v);
            fillOpts();
            changed();
            if (v) probe();
        };
        const pick = name => { closeMenu(); commit(name); model.value = aiCfg().model; model.blur(); };
        model.addEventListener('focus', () => { setTimeout(() => { if (model.getRootNode().activeElement === model) model.select(); }, 0); renderMenu(); }); // 延后全选: 鼠标点击聚焦时 mouseup 会取消立即的 select()
        model.addEventListener('input', renderMenu);
        // 失焦时恢复为已保存的模型: 只有点选列表项或按回车才会更换模型, 打到一半的字不会被当成模型名
        model.addEventListener('blur', () => { closeMenu(); model.value = aiCfg().model; });
        model.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!menu.classList.contains('on')) renderMenu();
                if (!items.length) return;
                act = e.key === 'ArrowDown' ? (act + 1) % items.length : (act <= 0 ? items.length : act) - 1;
                markAct();
            } else if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                const it = menu.classList.contains('on') && act >= 0 ? items[act] : null;
                const v = it ? it.name : model.value.trim();
                if (v) pick(v); else { closeMenu(); model.value = aiCfg().model; } // 空输入回车不删除已保存的模型
            }
        });
        // Esc: 正在搜索模型时只收起列表, 不关闭面板
        popHook = () => (model.getRootNode().activeElement === model ? (model.blur(), true) : false);
        // 失焦或点模板时保存; 格式不对不保存(输入的内容保留, 下方显示原因)
        const saveOpts = () => {
            const v = opts.value.trim();
            fillOpts();
            if (aiParseOpts(v).error || v === gmStr('ai_opts').trim()) return;
            Store.put('ai_opts', v);
            fillOpts();
            changed();
            if (aiCfg().model) probe();
        };
        const setOpts = v => { opts.value = v; saveOpts(); };
        opts.addEventListener('input', () => fillOpts());
        opts.addEventListener('change', saveOpts);
        fillModels();
        fillOpts(true);
        updWarn();
        if (!aiCfg().base) setSt('支持 OpenAI 兼容接口：OpenAI、DeepSeek、通义千问、Kimi、智谱、OpenRouter、硅基流动、Ollama，以及 new-api 等网关');
        return h('div', { className: 'sec ai' }, h('div', { className: 'sec-t', textContent: 'LLM 翻译' }),
            field('接口地址', base),
            field('API Key', key), warn,
            field('模型', h('div', { className: 'line' }, combo, fetchBtn)),
            field('提供商选项', h('div', {}, opts, tpls, optsSub)),
            h('div', { className: 'line ai-foot' }, st, testBtn));
    };

    const pages = { site: h('div', { className: 'page' }), global: h('div', { className: 'page' }), rules: h('div', { className: 'page' }) };

    // 当前网站: 本站引擎、本站设置(默认沿用全局), 以及每个翻译位置的开关和显示方式
    const renderSite = () => {
        const page = pages.site;
        page.replaceChildren();
        const rule = Scanner.rule || GetActiveRule();
        if (!rule) { page.append(h('div', { className: 'empty', textContent: '当前页面没有匹配的网站规则' })); return; }
        const engineKey = siteKey('translate_choice', rule);
        const hint = h('div', { className: 'hint' });
        const updateHint = () => { hint.textContent = keyHint(resolveEngineName(rule)); hint.style.display = hint.textContent ? '' : 'none'; };
        const globalEngine = Store.get('translate_choice');
        const sel = engineSelect(Store.get(engineKey, ''), v => {
            Store.put(engineKey, v);
            updateHint();
            applied();
        }, `跟随全局（${globalEngine}）`);
        updateHint();
        page.append(sec(`本站设置 · ${siteLabel(rule)}`,
            row('翻译引擎', sel), hint,
            ...Object.entries(BASE_OPTIONS).filter(([, d]) => d.site)
                .map(([key, def]) => row(def.declare, tri(siteKey(key, rule), () => CFG[key], '全局')))));
        // 列出本站所有规则的翻译位置(当前页面的规则排在最前), 例如 YouTube 视频页里也能设置直播聊天
        const adv = Object.entries(BASE_OPTIONS).filter(([, d]) => d.option_enable);
        const group = rules.filter(r => siteOf(r) === siteOf(rule)).sort((a, b) => (b === rule) - (a === rule));
        for (const r of group) {
            const title = group.length > 1 ? `翻译位置 · ${ruleLabel(r)}${r === rule ? '（当前页面）' : ''}` : '翻译位置';
            page.append(sec(title, ...r.options.map(option => {
                const enableKey = Store.key.opt(r, option);
                const extra = adv.map(([key, def]) => row(def.declare, tri(Store.key.opt(r, option, key), () => siteSetting(key, r), '本站')));
                return h('div', { className: 'opt' },
                    row(option.name, sw(optionEnabled(r, option), v => { Store.set(enableKey, v); applied(); }), option.desc),
                    h('details', {}, h('summary', { textContent: '显示方式' }), extra));
            })));
        }
    };

    // 全局设置: 默认引擎和所有通用开关
    const renderGlobal = () => {
        const page = pages.global;
        page.replaceChildren();
        const hint = h('div', { className: 'hint' });
        const updateHint = () => { hint.textContent = keyHint(Store.get('translate_choice')); hint.style.display = hint.textContent ? '' : 'none'; };
        const sel = engineSelect(Store.get('translate_choice'), v => { Store.set('translate_choice', v); updateHint(); applied(); });
        updateHint();
        page.append(
            sec('翻译引擎', row('默认引擎', sel, '各网站可在「当前网站」里单独指定'), hint),
            renderAi(updateHint),
            sec('通用', ...Object.entries(BASE_OPTIONS).map(([key, def]) => row(def.declare, sw(CFG[key], v => { Store.set(key, v); applied(); })))));
    };

    // 网站规则: 树形结构 网站 → 规则(同一网站有多条时) → 翻译位置; 网站的开关会同时开关它下面的所有规则
    const openNodes = new Set();
    let rulesOpened = false;
    const renderRules = () => {
        const page = pages.rules;
        page.replaceChildren();
        const active = Scanner.rule || GetActiveRule();
        if (!rulesOpened && active) { openNodes.add('site:' + siteOf(active)); openNodes.add('rule:' + active.id); } // 首次打开时展开当前网站
        rulesOpened = true;
        const ruleOn = ruleEnabled;
        const redraw = () => { applied(); renderRules(); };
        const badge = text => h('span', { className: 'badge', textContent: text });
        const cnt = text => h('span', { className: 'cnt', textContent: text });
        const small = (checked, onchange) => { const s = sw(checked, onchange); s.classList.add('sm'); return s; };
        const node = (cls, label, extra, control, kids, key) => {
            const box = kids.length ? h('div', { className: 'tkids' }, kids) : null;
            const el = h('div', { className: 'tnode ' + cls + (box && key && openNodes.has(key) ? ' open' : '') });
            el.append(h('div', {
                className: 'thead' + (box ? ' fold' : ''),
                onclick: e => {
                    if (!box || e.target.closest('.sw')) return; // 点开关只切换开关, 不展开/收起
                    const open = el.classList.toggle('open');
                    if (key) { if (open) openNodes.add(key); else openNodes.delete(key); }
                },
            }, h('span', { className: 'caret' + (box ? '' : ' leaf') }), h('div', { className: 'lbl' }, label, ...extra.filter(Boolean)), control));
            if (box) el.append(box);
            return el;
        };
        const optLeaf = (r, option) => {
            const k = Store.key.opt(r, option);
            return node('l3', option.name, [option.desc ? h('div', { className: 'sub', textContent: option.desc }) : null],
                small(optionEnabled(r, option), v => { Store.set(k, v); applied(); }), []);
        };
        const ruleNode = r => node('l2' + (ruleOn(r) ? '' : ' dim'), ruleLabel(r),
            [r === active ? badge('当前页面') : null, cnt(`${r.options.length} 个翻译位置`)],
            sw(ruleOn(r), v => { Store.set(Store.key.rule(r), v); redraw(); }),
            r.options.map(o => optLeaf(r, o)), 'rule:' + r.id);
        const groups = new Map();
        for (const r of rules) { const s = siteOf(r); if (!groups.has(s)) groups.set(s, []); groups.get(s).push(r); }
        const tree = h('div', { className: 'tree' });
        for (const [s, list] of groups) {
            const on = list.filter(ruleOn).length;
            const single = list.length === 1;
            const ctl = sw(on === list.length, v => { list.forEach(r => Store.set(Store.key.rule(r), v)); redraw(); });
            ctl.indeterminate = on > 0 && on < list.length; // 部分规则开启: 点一下全部开启
            tree.append(node('l1' + (on ? '' : ' dim'), siteLabel(list[0]),
                [active && siteOf(active) === s ? badge('当前网站') : null, cnt(single ? `${list[0].options.length} 个翻译位置` : `${list.length} 条规则`)],
                ctl, single ? list[0].options.map(o => optLeaf(list[0], o)) : list.map(ruleNode), 'site:' + s));
        }
        page.append(h('div', { className: 'sub tip', textContent: '点击网站展开查看规则和翻译位置；关闭网站会同时关闭它下面的所有规则。' }), tree);
    };

    const renderers = { site: renderSite, global: renderGlobal, rules: renderRules };
    const tabDefs = [['site', '当前网站'], ['global', '全局设置'], ['rules', '网站规则']];
    let currentTab = null;
    const show = id => {
        currentTab = id;
        painters = [];
        renderers[id](); // 每次切换都按最新设置重绘(其他标签页可能改过)
        tabDefs.forEach(([k], i) => { tabs[i].classList.toggle('on', k === id); pages[k].classList.toggle('on', k === id); });
    };
    const tabs = tabDefs.map(([id, text]) => h('button', { type: 'button', className: 'tab', textContent: text, onclick: () => show(id) }));

    const statusText = h('span');
    const status = h('div', { className: 'status' }, h('span', { className: 'dot' }), statusText);

    const foot = h('div', { className: 'foot' },
        h('button', { type: 'button', className: 'btn', textContent: 'LLM 设置', title: '在「全局设置」里配置 LLM 翻译的接口地址、Key 和模型', onclick: () => show('global') }),
        h('button', {
            type: 'button', className: 'btn', textContent: '重试失败项', title: '解除暂停，从选择的引擎重新开始，并重新翻译页面上报错的内容',
            onclick: () => {
                Translator.resetFailures();
                bulkRetry = true;
                try { document.querySelectorAll('[data-translate-error]').forEach(s => s.click()); } finally { bulkRetry = false; }
                Scanner.schedule();
                say('已重试');
            },
        }),
        h('button', { type: 'button', className: 'btn', textContent: '清空缓存', onclick: () => { Cache.clear(); say('缓存已清空'); } }));

    const close = () => { mask.style.display = 'none'; };
    const card = h('div', { className: 'card' },
        h('div', { className: 'head' },
            h('a', { className: 'title', textContent: 'Glossa', href: 'https://github.com/LINKKDON/glossa', target: '_blank', rel: 'noopener noreferrer', title: '在 GitHub 上查看 Glossa（新标签页打开）' }),
            version ? h('span', { className: 'ver', textContent: 'v' + version }) : null,
            toast,
            h('button', { type: 'button', className: 'x', textContent: '×', title: '关闭', onclick: close })),
        status,
        h('div', { className: 'tabs' }, tabs),
        h('div', { className: 'body' }, pages.site, pages.global, pages.rules),
        foot);
    const mask = h('div', { className: 'mask', onclick: e => { if (e.target === mask) close(); } }, card);
    const open = () => {
        show(currentTab || ((Scanner.rule || GetActiveRule()) ? 'site' : 'global'));
        Panel.sync();
        mask.style.display = 'flex';
    };
    // 面板打开时 Esc 只关闭面板, 不传给页面(避免 YouTube 退出全屏等)
    window.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || mask.style.display !== 'flex') return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (popHook && popHook()) return;
        close();
    }, true);
    // 在面板输入框里打字时, 按键不传给页面(避免触发 YouTube 等网站的快捷键); 文字输入是默认行为, 不受影响
    // 冒泡到遮罩层时截停: 面板内的输入框照常收到按键, 页面收不到(Esc 由上面的捕获监听单独处理)
    for (const t of ['keydown', 'keyup', 'keypress']) mask.addEventListener(t, e => { if (e.key !== 'Escape') e.stopPropagation(); });

    // 悬浮球图标(Material「translate」图标), 用 createElementNS 构建, 不使用 innerHTML
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(SVG_NS, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const iconPath = document.createElementNS(SVG_NS, 'path');
    iconPath.setAttribute('fill', 'currentColor');
    iconPath.setAttribute('d', 'M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0 0 14.07 6H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z');
    icon.append(iconPath);
    const ball = h('div', {
        className: 'ball',
        title: 'Glossa 控制面板（可拖动，拖到左右边缘会自动吸附）',
    }, icon);
    placeBall(ball);
    // Pointer Events 统一处理鼠标与触摸拖动; 松手时离左右边缘不到 DOCK_GAP 就吸附并半隐藏
    const DOCK_GAP = 40;
    let drag = null;
    ball.addEventListener('pointerdown', e => {
        e.stopPropagation();
        // 按未位移的位置计算起点: 吸附时的 translateX(±50%) 和悬停放大都不计入(触屏没有悬停, 位移仍在)
        const vw = viewport().w, size = ball.offsetWidth || 32;
        const right = ball.dataset.dock === 'left' ? size : ball.dataset.dock === 'right' ? vw : vw - (parseFloat(ball.style.right) || 0);
        drag = { x: e.clientX, y: e.clientY, dx: right - e.clientX, dy: e.clientY - (parseFloat(ball.style.top) || 0), moved: false };
        ball.setPointerCapture(e.pointerId);
    });
    ball.addEventListener('pointermove', e => {
        if (!drag) return;
        if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
        if (!drag.moved) {
            drag.moved = true;
            delete ball.dataset.dock; // 拖动时先从边缘滑出
            ball.classList.add('dragging');
            ball.style.left = 'auto';
        }
        const size = ball.offsetWidth || 32, { w: vw, h: vh } = viewport();
        ball.style.right = Math.min(Math.max(vw - e.clientX - drag.dx, 0), Math.max(vw - size, 0)) + 'px';
        ball.style.top = Math.min(Math.max(e.clientY - drag.dy, 0), Math.max(vh - size, 0)) + 'px';
    });
    ball.addEventListener('pointerup', e => {
        if (!drag) return;
        e.stopPropagation();
        const moved = drag.moved;
        drag = null;
        ball.classList.remove('dragging');
        if (moved) {
            const r = ball.getBoundingClientRect();
            const dock = r.left < DOCK_GAP ? 'left' : viewport().w - r.right < DOCK_GAP ? 'right' : '';
            Store.set('position_dock', dock);
            Store.set('position_right', ball.style.right);
            Store.set('position_top', ball.style.top);
            placeBall(ball);
        } else {
            open();
        }
    });
    ball.addEventListener('pointercancel', () => { drag = null; ball.classList.remove('dragging'); placeBall(ball); });

    shadow.append(mask, ball);
    // 面板未打开时不重绘: 打开时 show() 会按最新设置重新渲染
    const repaint = () => { if (mask.style.display !== 'flex') return; if (currentTab === 'rules') renderRules(); else painters.forEach(p => p()); };
    Object.assign(Panel, { ball, mask, status, statusText, repaint, openTab: id => { currentTab = id; open(); } });
    document.addEventListener('fullscreenchange', () => Panel.sync());
    let resizeTimer = null; // 窗口缩小后把悬浮球拉回可视范围
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => placeBall(ball), 200); });
    Panel.sync();
}

// 视口尺寸(不含滚动条, fixed 定位从滚动条内侧算起); 没有 DOCTYPE 的怪异模式页面(如 Hacker News)要从 body 取
function viewport() {
    const el = document.compatMode === 'CSS1Compat' || !document.body ? document.documentElement : document.body;
    return { w: el.clientWidth || window.innerWidth, h: el.clientHeight || window.innerHeight };
}

// 悬浮球位置: 吸附在左/右边缘时半隐藏(鼠标移上去滑出), 否则按保存的 right/top 放置
function placeBall(ball) {
    const dock = Store.get('position_dock');
    const size = ball.offsetWidth || 32;
    const { w: vw, h: vh } = viewport();
    const top = parseFloat(Store.get('position_top')) || 0;
    ball.style.top = Math.min(Math.max(top, 0), Math.max(vh - size, 0)) + 'px';
    // 窗口变窄或换到小屏设备时, 保存的位置也限制在可视范围内
    const right = Math.min(Math.max(parseFloat(Store.get('position_right')) || 0, 0), Math.max(vw - size, 0));
    if (dock === 'left' || dock === 'right') ball.dataset.dock = dock; else delete ball.dataset.dock;
    ball.style.left = dock === 'left' ? '0px' : 'auto';
    ball.style.right = dock === 'left' ? 'auto' : dock === 'right' ? '0px' : right + 'px';
}

// 悬浮球与面板状态: 位置/显示、当前引擎、冷却提示(红框=暂停中, 橙框=已自动切换到备用引擎)
const Panel = {
    ball: null,
    mask: null,
    status: null,
    statusText: null,
    // withPosition: 只在设置变更时同步位置, 避免拖动途中被状态刷新拉回原位
    sync(withPosition = false) {
        if (!IS_TOP || !this.ball) return;
        const show = Store.get('show_translate_ball');
        this.ball.style.display = !show || (CFG.fullscrenn_hidden && document.fullscreenElement) ? 'none' : 'flex';
        if (!show) this.mask.style.display = 'none';
        if (withPosition) {
            placeBall(this.ball);
        }
        const T = Translator;
        const down = T.isDown();
        const auto = !!(T.preferred && T.engineName && T.engineName !== T.preferred);
        const rule = Scanner.rule || GetActiveRule();
        const savedSite = rule ? Store.get(siteKey('translate_choice', rule), '') : '';
        // 网站引擎存的是已移除的引擎名时实际会回退到全局引擎, 状态里不能再显示「本站单独设置」
        const siteEngine = savedSite && (savedSite === OFF_ENGINE || ENGINES[savedSite]) ? savedSite : '';
        const msg = !T.preferred ? (siteEngine === OFF_ENGINE ? '本站已关闭翻译' : '翻译已关闭')
            : down ? (T.downErr && T.downErr.message) || '翻译暂停中'
            : auto ? `当前引擎：${T.engineName}（「${T.preferred}」不可用，已自动切换）`
            : `当前引擎：${T.engineName}${siteEngine ? '（本站单独设置）' : ''}`;
        this.ball.dataset.state = !T.preferred ? 'off' : down ? 'down' : auto ? 'auto' : 'ok'; // 外圈颜色: 橙=已自动切换, 红=暂停
        this.ball.title = 'Glossa 控制面板（可拖动，拖到左右边缘会自动吸附）\n' + msg;
        if (this.status) {
            this.status.dataset.state = !T.preferred ? 'off' : down ? 'down' : auto ? 'auto' : 'ok';
            this.statusText.textContent = msg;
        }
    },
};

// 设置即时生效: 面板/菜单/其他标签页修改设置后, 不用刷新页面
const Settings = {
    timer: null,
    init() {
        if (!Store.canListen) return; // 不支持监听时, 面板和菜单仍会直接调用 scheduleApply
        // 网站级键全部监听: 其他标签页改了网站设置时, 本页面板的三态按钮也能同步刷新
        const siteKeys = ['translate_choice', ...Object.keys(BASE_OPTIONS).filter(k => BASE_OPTIONS[k].site)];
        const keys = [...Object.keys(BASE_OPTIONS), 'translate_choice', 'ai_base', 'apikey:ai', 'ai_model', 'ai_opts', 'show_translate_ball', 'position_top', 'position_right', 'position_dock', ...rules.map(r => Store.key.rule(r)),
            ...[...new Set(rules.map(siteOf))].flatMap(s => siteKeys.map(k => Store.key.site(s, k)))];
        for (const key of keys) Store.listen(key, () => this.scheduleApply());
        // 其他标签页修好了 AI 配置: 本页立即解除因配置错误进入的暂停
        for (const key of ['ai_base', 'apikey:ai', 'ai_model']) Store.listen(key, (k, o, n, remote) => { if (remote && Translator.preferred === AI_ENGINE) Translator.resetFailures(); });
        Store.listen('ai_caps', (k, o, n, remote) => { if (remote) aiCapsMemo = null; });
    },
    scheduleApply() {
        if (this.timer) return;
        this.timer = setTimeout(() => { this.timer = null; this.apply(); }, 50);
    },
    apply() {
        loadCfg();
        syncEngine();
        if (!siteSetting('lazy_translate', GetActiveRule())) Lazy.flush();
        Scanner.start(); // 未启动则启动, 已启动则按新的规则开关重新匹配并重扫
        if (IS_TOP) {
            if (!Panel.ball && Store.get('show_translate_ball')) initPanel();
            else Panel.sync(true);
        }
        if (Panel.repaint) Panel.repaint(); // 面板里「默认·开/关」按新设置重绘
    },
};

// 按当前网站解析引擎(网站单独设置 > 全局), 有变化时切换
function syncEngine() {
    const name = resolveEngineName(GetActiveRule());
    const next = name === OFF_ENGINE ? null : name;
    if (next === Translator.preferred) return;
    console.log(next ? `[Glossa] 引擎改为「${next}」` : '[Glossa] 翻译已关闭');
    Translator.use(next);
    Translator.resetFailures();
}

/* ============================ 启动 ============================ */

async function bootstrap() {
    if (typeof __TEST__ !== 'undefined') return; // 测试环境只加载定义
    // 最先执行: 记录设置版本, 以后设置格式变化时在这里迁移; 出错不影响启动(未记录版本, 下次重试)
    try { migrateSettings(); } catch (err) { console.error('[Glossa] 设置迁移失败', err); }
    if (IS_TOP) registerMenus();
    await Cache.init();
    const name = resolveEngineName(GetActiveRule());
    Translator.use(name === OFF_ENGINE ? null : name);
    // 始终启动: 全局或本站关闭时也要监听站内跳转, 跳到单独开启了翻译的网站/页面后才能开始翻译
    Scanner.start();
    if (!Translator.engine) console.log('[Glossa] 翻译已关闭');
    if (IS_TOP && !Panel.ball && Store.get('show_translate_ball')) initPanel(); // 启动期间菜单可能已创建过面板
    // 冷却结束、切换引擎: 重扫页面并刷新悬浮球状态
    Translator.onChange(() => { Scanner.schedule(); Panel.sync(); });
    Settings.init();
}

bootstrap().catch(err => console.error('[Glossa] 启动失败', err));
