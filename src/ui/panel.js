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

