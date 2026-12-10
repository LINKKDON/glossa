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

