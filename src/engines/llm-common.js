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
