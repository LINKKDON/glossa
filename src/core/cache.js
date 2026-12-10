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

