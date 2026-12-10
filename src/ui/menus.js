/* ============================ 油猴菜单 ============================ */

function registerMenus() {
    GM_registerMenuCommand('重置悬浮球位置', () => {
        Store.set('position_top', '9px');
        Store.set('position_right', '9px');
        Store.set('position_dock', '');
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('隐藏/显示悬浮球', () => {
        Store.set('show_translate_ball', !Store.get('show_translate_ball'));
        Settings.scheduleApply();
    });
    GM_registerMenuCommand('LLM 翻译设置', () => { if (!Panel.ball) initPanel(); if (Panel.openTab) Panel.openTab('global'); });
    GM_registerMenuCommand('清空翻译缓存', () => { Cache.clear(); alert('翻译缓存已清空'); });
}

