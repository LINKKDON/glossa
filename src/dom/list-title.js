// 列表里的标题(YouTube 首页/搜索/观看页侧栏、创意工坊浏览页、Nexus 模组列表):
// 译文放在标题下方, 自动换行、最多 3 行(超出省略, 完整译文在悬停提示里), 不撑乱卡片布局; 不改原标题的行数限制
// 列表卡片常被站点复用(虚拟列表、换页), 记下原文, 文字变了就撤掉旧译文重新翻译
const listTitleText = e => (e.textContent || '').replace(/\s+/g, ' ').trim();
const listTrans = new WeakMap(); // 标题元素 → 它的译文节点(译文不在标题元素内部)
const listReinserts = new WeakMap(); // 译文被站点删掉后重新插入的次数(最多 3 次, 防止和站点来回拉扯)
function dropListTitle(el) {
    const n = listTrans.get(el);
    if (n) n.remove();
    listTrans.delete(el);
}
// 元素里实际文字的颜色(跳过脚本自己插入的节点): 译文/动画继承到的是外层容器的颜色,
// YouTube 深色模式只给文字本身设了浅色, 外层仍是深色, 不取实际颜色会几乎看不见
function textColorOf(el) {
    try {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) if (n.textContent.trim() && n.parentElement && !isOwnNode(n.parentElement)) return getComputedStyle(n.parentElement).color;
        return getComputedStyle(el).color;
    } catch (e) { return ''; }
}
function listTitleSelector(sel, filter = null) {
    // cleanOnly: 选项关闭时只做复用检测与清理, 不跑过滤函数、不写属性、不返回元素
    const fn = (cleanOnly = false) => {
        const out = [];
        for (const el of document.querySelectorAll(sel)) {
            if (isOwnNode(el)) continue;
            const text = listTitleText(el);
            if ((el.dataset[MARK] || claimed.has(el)) && el.dataset.translateSrc !== text) { dropListTitle(el); release(el); }
            // 站点只重新渲染了外层, 译文节点被移除而标题没变: 撤销标记重新插入(命中缓存, 不会再发请求)
            const n = listTrans.get(el);
            if (n && !n.isConnected && el.dataset[MARK] && !cleanOnly) {
                const k = (listReinserts.get(el) || 0) + 1;
                if (k <= 3) { listReinserts.set(el, k); dropListTitle(el); release(el); }
            }
            if (cleanOnly) continue;
            if (!text || el.dataset[MARK] || claimed.has(el)) continue;
            if (filter && !filter(el)) continue;
            el.dataset.translateSrc = text;
            out.push(el);
        }
        return out;
    };
    fn.cleanup = true; // 选项关闭时扫描仍调用它来清理复用卡片上的旧译文
    return fn;
}
function listTitleSetter(place) {
    return ({ element, translatorName, text, rawText, rule, option, error }) => {
        if (listTitleText(element) !== String(rawText || '')) return; // 请求期间卡片已被复用成别的内容
        dropListTitle(element);
        const span = document.createElement('span');
        span.className = NODE_CLASS;
        span.dataset[MARK] = 'processed';
        // 之前是单行省略, 侧栏较窄时译文只剩半句; 改为换行, 最多 3 行
        span.style.cssText = 'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-size:0.82em;font-weight:normal;font-style:normal;line-height:1.4;margin-top:0.1em;opacity:0.72;white-space:normal;overflow-wrap:anywhere;max-width:100%';
        const color = textColorOf(element);
        if (color) span.style.color = color;
        if (optionSetting('show_info', rule, option)) span.append(engineBadge(translatorName));
        if (error) {
            span.append('翻译出错（点击重试）');
            span.title = error;
            span.dataset.translateError = '1';
            span.style.cursor = 'pointer';
            span.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); listTrans.delete(element); retryElement(element, span); });
        } else {
            span.append(text || '翻译异常');
            span.title = text || '';
        }
        place(element, span);
        listTrans.set(element, span);
    };
}
