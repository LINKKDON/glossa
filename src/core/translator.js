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

