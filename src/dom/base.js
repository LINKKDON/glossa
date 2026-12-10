/* ============================ DOM 工具 ============================ */

const MARK = 'translate';            // data-translate 标记
const NODE_CLASS = 'translate-processed-node';
const claimed = new WeakSet();       // 正在处理/已处理的元素(弱引用, 不阻止 GC)
const silentRetries = new WeakMap(); // 元素因冷却被静默重试的次数

// 撤销标记, 让元素在下次扫描时重新处理(冷却、关闭翻译、规则变化、元素被移出页面时用)
function release(el) {
    if (el && el.dataset) delete el.dataset[MARK];
    claimed.delete(el);
}

function isOwnNode(el) {
    return !!(el.closest && el.closest('.' + NODE_CLASS));
}

function baseSelector(selector, customFilter) {
    return () => {
        let items = Array.from(document.querySelectorAll(selector)).filter(item =>
            !item.dataset[MARK] &&
            !claimed.has(item) &&
            !isOwnNode(item) &&
            !Array.from(item.children).some(child => child.dataset && child.dataset[MARK]));
        if (customFilter) items = customFilter(items);
        return items;
    };
}

function baseTextGetter(e) {
    return e.innerText || e.textContent || '';
}

function unclamp(el) {
    if (!el || el.nodeType !== 1) return;
    // 部分站点(如 YouTube 新版评论)的自定义元素会覆盖 style 属性, 不能假定其为 CSSStyleDeclaration
    try {
        const s = el.style;
        if (s && typeof s.setProperty === 'function') {
            s.setProperty('-webkit-line-clamp', 'unset');
            s.setProperty('max-height', 'unset');
            return;
        }
    } catch (e) { /* 回退到 style 属性 */ }
    try {
        const cur = el.getAttribute('style') || '';
        if (!/line-clamp:\s*unset/.test(cur)) {
            const sep = cur && !cur.trim().endsWith(';') ? ';' : '';
            el.setAttribute('style', cur + sep + '-webkit-line-clamp:unset;max-height:unset');
        }
    } catch (e) { /* 忽略 */ }
}

