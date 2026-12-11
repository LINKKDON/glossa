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

