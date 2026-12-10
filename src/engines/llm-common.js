/* ---------- LLM 翻译(OpenAI 兼容的 Chat Completions 接口) ---------- */
const AI_ENGINE = 'AI翻译';
// 思考程度: 「默认」不发送思考参数, 由模型自己决定; 翻译用不着深度推理, 推荐「关闭思考」, 最快也最省
const AI_EFFORTS = [['', '默认（不指定）'], ['none', '关闭思考（推荐）'], ['minimal', '最少'], ['low', '低'], ['medium', '中'], ['high', '高']];
// 思考参数写法: 各家接口控制思考的字段不一样, 「自动判断」按接口地址和模型名选择
const AI_STYLES = [
    ['auto', '自动判断'],
    ['openai', 'reasoning_effort（OpenAI、Gemini 等）'],
    ['lean', '默认不思考的模型（经网关的 DeepSeek、Claude 等）'],
    ['openrouter', 'reasoning（OpenRouter）'],
    ['thinking', 'thinking.type（智谱 GLM、火山方舟豆包等）'],
    ['qwen', 'enable_thinking（阿里百炼 Qwen3）'],
    ['vllm', 'chat_template_kwargs（vLLM、SGLang 自建）'],
    ['claude', 'thinking.budget_tokens（Anthropic 官方接口）'],
    ['off', '从不发送思考参数'],
];
// 推理专用版本: 思考关不掉, 只能换模型
const AI_FORCED_THINK = /reasoner|(^|[-_/:])r1([-_:.]|$)|thinking|qwq/i;
const AI_BUDGET = { minimal: 1024, low: 1024, medium: 4096, high: 16384 };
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
function aiCfg() {
    const effort = String(Store.get('ai_effort', '') || '');
    const style = String(Store.get('ai_style', 'auto') || 'auto');
    return {
        base: aiBase(Store.get('ai_base', '')),
        key: String(Store.get('apikey:ai', '') || '').trim(),
        model: String(Store.get('ai_model', '') || '').trim(),
        effort: AI_EFFORTS.some(([v]) => v === effort) ? effort : '',
        style: AI_STYLES.some(([v]) => v === style) ? style : 'auto',
    };
}
// 每个模型的能力记录: { effort: 模型列表标明能否思考, src: 'meta', rejected: [接口拒绝过的思考参数], noCap: 接口不认输出长度上限 }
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

// 自动判断写法: 先看接口地址(官方接口), 再看模型名(new-api、one-api 等网关转发时)
function aiAutoStyle(base, model) {
    let host = '';
    try { host = new URL(base).hostname.toLowerCase(); } catch (e) { /* 地址无效 */ }
    const m = String(model || '').toLowerCase();
    if (/(^|\.)openrouter\.ai$/.test(host)) return 'openrouter';
    if (/(^|\.)anthropic\.com$/.test(host)) return 'claude';
    if (/deepseek|claude|haiku|sonnet|opus/.test(m)) return 'lean';
    if (/(^|\.)(bigmodel\.cn|z\.ai|volces\.com)$/.test(host) || /glm-(4\.[5-9]|[5-9])|doubao/.test(m)) return 'thinking';
    if (/dashscope/.test(host) || /qwen3/.test(m)) return 'qwen';
    return 'openai';
}
// 某种写法下某一档要发送的参数(可能有多种候选, 依次尝试); lean: 发送后模型基本不思考
function aiThink(style, effort) {
    const off = effort === 'none' || effort === 'minimal';
    if (!effort) return { variants: [], lean: style === 'lean' || style === 'claude' };
    switch (style) {
        case 'openai': return { variants: effort === 'none' ? [{ reasoning_effort: 'none' }, { reasoning_effort: 'minimal' }] : [{ reasoning_effort: effort }], lean: off };
        case 'lean': return { variants: off ? [] : [{ reasoning_effort: effort }], lean: off };
        case 'openrouter': return { variants: [effort === 'none' ? { reasoning: { enabled: false } } : { reasoning: { effort, exclude: true } }], lean: off };
        case 'thinking': return { variants: [{ thinking: { type: off ? 'disabled' : 'enabled' } }], lean: off };
        case 'qwen': return { variants: [off ? { enable_thinking: false } : { enable_thinking: true, thinking_budget: AI_BUDGET[effort] }], lean: off };
        case 'vllm': return { variants: [{ chat_template_kwargs: { enable_thinking: !off } }], lean: off };
        case 'claude': return { variants: off ? [] : [{ thinking: { type: 'enabled', budget_tokens: AI_BUDGET[effort] } }], lean: off };
        default: return { variants: [], lean: false };
    }
}
// 参数的文字形式(显示给用户, 也用作「被拒绝」记录的键): { thinking: { type: 'disabled' } } -> thinking.type=disabled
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
function aiPlan(cfg) {
    const style = cfg.style && cfg.style !== 'auto' ? cfg.style : aiAutoStyle(cfg.base, cfg.model);
    const caps = aiCaps(cfg.model);
    const metaOff = caps.src === 'meta' && caps.effort === false; // 模型列表标明不支持思考: 本来就不思考
    const forced = AI_FORCED_THINK.test(cfg.model || '');
    const t = metaOff ? { variants: [], lean: true } : aiThink(style, cfg.effort);
    const rejected = caps.rejected || [];
    const variants = t.variants.filter(v => !rejected.includes(aiSig(v)));
    return { style, forced, metaOff, all: t.variants, variants, lean: !forced && t.lean && (!t.variants.length || variants.length > 0) };
}
// 控制面板里「思考程度」下方的说明
function aiThinkInfo(cfg) {
    if (!cfg.model) return '';
    const p = aiPlan(cfg);
    const name = (AI_STYLES.find(([v]) => v === p.style) || [])[1] || p.style;
    let s;
    if (p.metaOff) s = '模型列表标明该模型不支持思考，不发送思考参数';
    else if (p.variants.length) s = '将发送 ' + p.variants.map(aiSig).join('；不被接受时改为 ');
    else if (p.all.length) s = '接口不接受这一档的思考参数，实际不会发送';
    else if (p.lean) s = '该模型默认不思考，无需发送参数';
    else s = cfg.effort ? '这种写法下不发送思考参数' : '不发送思考参数，由模型自己决定';
    if (p.forced) s += '。注意：这是推理专用模型，思考关不掉，追求速度可换非思考版本（如 deepseek-chat）';
    return `${cfg.style === 'auto' ? '自动 → ' : ''}${name}。${s}`;
}
const aiCapField = model => (/(^|\/)(o\d|gpt-5)/i.test(model) ? 'max_completion_tokens' : 'max_tokens');
// 输出长度上限: 中文译文的 token 数大致不超过原文字符数的 1.5 倍, 再留些余量
const aiTokenCap = (chars, items) => Math.min(8192, Math.max(512, Math.ceil(chars * 1.5) + 32 * items + 256));

// 发出一次请求; extra 是思考参数, cap 是输出长度上限(0 表示不限)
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
        const err = new TranslateError(text ? 'LLM 输出达到长度上限' : 'LLM 接口返回内容为空' + (finish === 'length' ? '（输出被截断，可调低思考程度）' : ''));
        err.truncated = finish === 'length';
        throw err;
    }
    // 实际思考了多少: 优先用 usage 里的推理 token 数, 没有时按返回的思考内容估算
    const details = data.usage && data.usage.completion_tokens_details;
    const tokens = Number(details && details.reasoning_tokens) || 0;
    const thought = [msg.reasoning_content, msg.reasoning, inline].filter(s => typeof s === 'string').join('').trim();
    return { text, think: tokens ? `${tokens} tokens` : thought ? `约 ${thought.length} 字` : '' };
}
// 翻译请求: 按写法带上思考参数; 接口不接受(400)时依次换下一种, 最后不带参数, 并记下来以后不再发送
// 模型不思考时按原文长度限制输出, 防止失控输出; 被截断或接口不认这个参数时去掉上限重发
async function aiCall(cfg, messages, { chars = 0, items = 1, timeout = 60000 } = {}) {
    const plan = aiPlan(cfg);
    let cap = plan.lean && chars && !aiCaps(cfg.model).noCap ? aiTokenCap(chars, items) : 0;
    const send = async extra => {
        try {
            return await aiChat(cfg, messages, { extra, cap, timeout });
        } catch (err) {
            const capErr = err.status === 400 && /max_(completion_)?tokens/i.test(err.message);
            if (!cap || !(err.truncated || capErr)) throw err;
            if (capErr) setAiCaps(cfg.model, { noCap: true });
            cap = 0;
            return aiChat(cfg, messages, { extra, timeout });
        }
    };
    const bad = [];
    const remember = () => {
        if (!bad.length) return;
        setAiCaps(cfg.model, { rejected: [...new Set([...(aiCaps(cfg.model).rejected || []), ...bad])] });
        console.warn(`[Glossa] 接口不接受思考参数「${bad.join('；')}」，以后不再发送`);
    };
    for (const v of plan.variants) {
        try {
            const r = await send(v);
            remember();
            return { ...r, sent: aiSig(v) };
        } catch (err) {
            if (err.status !== 400) throw err;
            bad.push(aiSig(v));
        }
    }
    const r = await send(null);
    remember();
    return { ...r, sent: '' };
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
