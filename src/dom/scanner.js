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

