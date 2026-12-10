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

