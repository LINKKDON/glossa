/* ---------- LLM 翻译(OpenAI 兼容的 Chat Completions 接口) ---------- */
const AI_ENGINE = 'AI翻译';
// 思考程度: 「默认」不发送该参数, 由模型自己决定; 翻译一般用「最少/低」就够, 更快也更省
const AI_EFFORTS = [['', '默认（不指定）'], ['minimal', '最少'], ['low', '低'], ['medium', '中'], ['high', '高']];
// 模型列表里明显不是对话模型的(向量、语音、绘图等)不显示
const AI_NON_CHAT = /embed|whisper|tts|dall-?e|moderation|transcri|rerank|realtime|speech|sora|audio|imagen|gpt-image/i;
const AI_PROMPT = '你是专业的翻译引擎。把用户发来的内容翻译成简体中文。只输出译文，不要解释，不要加引号或前缀；保留原文的换行、URL、@用户名、#话题、代码、表情符号和数字；没有通用中文译名的专有名词（人名、游戏名、模组名、品牌）保留原文；原文已经是中文时原样输出。';
const aiBatchPrompt = texts => `下面是一个 JSON 字符串数组，共 ${texts.length} 项。逐项翻译，输出同样顺序、同样项数的 JSON 字符串数组，不要输出其他任何内容：\n${JSON.stringify(texts)}`;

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
    return {
        base: aiBase(Store.get('ai_base', '')),
        key: String(Store.get('apikey:ai', '') || '').trim(),
        model: String(Store.get('ai_model', '') || '').trim(),
        effort: AI_EFFORTS.some(([v]) => v === effort) ? effort : '',
    };
}
// 每个模型的思考程度能力: { effort: true/false, src: 'meta'(模型列表标明) / 'probe'(测试得出), rejected: [接口拒绝过的档位] }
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
async function aiChat(cfg, messages, { effort = '', timeout = 60000 } = {}) {
    const body = { model: cfg.model, messages, stream: false };
    if (effort) body.reasoning_effort = effort;
    let res;
    try {
        res = await request({ method: 'POST', url: cfg.base + '/chat/completions', headers: aiHeaders(cfg.key), data: JSON.stringify(body), timeout, anonymous: true });
    } catch (err) { throw aiError(err); }
    const data = parseJSON(res.responseText, 'LLM 接口');
    const choice = data && Array.isArray(data.choices) && data.choices[0];
    const content = choice && choice.message && choice.message.content;
    const text = (typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => (p && p.text) || '').join('') : '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '').trim(); // 部分推理模型把思考过程放在正文里
    if (!text) throw new TranslateError('LLM 接口返回内容为空' + (choice && choice.finish_reason === 'length' ? '（输出被截断，可调低思考程度）' : ''));
    return text;
}
// 翻译请求: 带上选择的思考程度; 接口不接受这一档(400)时去掉参数重试, 并记下来以后不再发送
async function aiCall(cfg, messages) {
    const caps = aiCaps(cfg.model);
    const effort = cfg.effort && caps.effort !== false && !(caps.rejected || []).includes(cfg.effort) ? cfg.effort : '';
    try {
        return await aiChat(cfg, messages, { effort });
    } catch (err) {
        if (!effort || err.status !== 400) throw err;
        const text = await aiChat(cfg, messages);
        setAiCaps(cfg.model, { rejected: [...new Set([...(caps.rejected || []), effort])] });
        console.warn(`[Glossa] 接口不接受思考程度「${effort}」（${err.message}），已改为不发送该参数`);
        return text;
    }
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
// 获取模型列表(GET /models); OpenRouter 等会列出模型支持的参数, 顺便记下能否调节思考程度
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
// 测试连接, 并检测接口是否接受思考程度参数: 先带 reasoning_effort 请求, 400 时去掉再试
async function aiProbe(cfg) {
    if (!cfg.base || !cfg.model) throw new TranslateError('请先填写接口地址并选择模型');
    const messages = [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: 'Hello, world!' }];
    const known = aiCaps(cfg.model);
    if (known.src !== 'meta' || known.effort) {
        const t0 = Date.now();
        try {
            const text = await aiChat(cfg, messages, { effort: 'low', timeout: 30000 });
            if (known.src !== 'meta') setAiCaps(cfg.model, { effort: true, src: 'probe' });
            return { ms: Date.now() - t0, text };
        } catch (err) { if (err.status !== 400) throw err; }
    }
    const t1 = Date.now();
    const text = await aiChat(cfg, messages, { timeout: 30000 });
    if (known.src !== 'meta') setAiCaps(cfg.model, { effort: false, src: 'probe' });
    return { ms: Date.now() - t1, text };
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

