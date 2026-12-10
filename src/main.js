/* ============================ 启动 ============================ */

async function bootstrap() {
    if (typeof __TEST__ !== 'undefined') return; // 测试环境只加载定义
    // 最先执行: 记录设置版本, 以后设置格式变化时在这里迁移; 出错不影响启动(未记录版本, 下次重试)
    try { migrateSettings(); } catch (err) { console.error('[Glossa] 设置迁移失败', err); }
    if (IS_TOP) registerMenus();
    await Cache.init();
    const name = resolveEngineName(GetActiveRule());
    Translator.use(name === OFF_ENGINE ? null : name);
    // 始终启动: 全局或本站关闭时也要监听站内跳转, 跳到单独开启了翻译的网站/页面后才能开始翻译
    Scanner.start();
    if (!Translator.engine) console.log('[Glossa] 翻译已关闭');
    if (IS_TOP && !Panel.ball && Store.get('show_translate_ball')) initPanel(); // 启动期间菜单可能已创建过面板
    // 冷却结束、切换引擎: 重扫页面并刷新悬浮球状态
    Translator.onChange(() => { Scanner.schedule(); Panel.sync(); });
    Settings.init();
}

bootstrap().catch(err => console.error('[Glossa] 启动失败', err));
