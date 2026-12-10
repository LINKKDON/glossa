// 翻译中的小动画: 请求超过 300ms 才显示(命中缓存时不闪), 三个圆点依次起伏; 用 Web Animations, 不往页面注入样式
// 圆点颜色取元素里实际文字的颜色: 有的网站只给文字本身设颜色, 外层容器仍是默认黑色, 继承 currentColor 在深色背景上会看不见
// 圆点不能太小太淡: 深色背景上 0.32em、最低约 14% 不透明度的圆点几乎看不出来
// 列表标题(YouTube 首页等)限制了行数并隐藏溢出, 圆点插在标题里面会被裁掉: 传入 place 时把圆点另起一行放到译文将出现的位置
const Pending = {
    DELAY: 300,
    show(el, place = null) {
        const p = { node: null, timer: null, anims: [] };
        p.timer = setTimeout(() => {
            p.timer = null;
            if (!el.isConnected) return;
            const node = document.createElement('span');
            node.className = NODE_CLASS;
            node.dataset[MARK] = 'processed';
            node.title = '翻译中…';
            node.style.cssText = place
                ? 'display:flex;align-items:center;gap:0.3em;margin:0.4em 0 0.2em;line-height:1;opacity:0.9;user-select:none;pointer-events:none'
                : 'display:inline-flex;align-items:center;gap:0.25em;margin-left:0.45em;vertical-align:middle;opacity:0.85;user-select:none;pointer-events:none';
            const color = textColorOf(el);
            if (color) node.style.color = color;
            const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
            for (let i = 0; i < 3; i++) {
                const dot = document.createElement('span');
                dot.style.cssText = 'display:inline-block;width:0.4em;height:0.4em;min-width:6px;min-height:6px;border-radius:50%;background:currentColor';
                node.append(dot);
                if (!still && typeof dot.animate === 'function') {
                    p.anims.push(dot.animate([
                        { opacity: 0.35, transform: 'translateY(0)' },
                        { opacity: 1, transform: 'translateY(-0.2em)' },
                        { opacity: 0.35, transform: 'translateY(0)' },
                    ], { duration: 900, delay: i * 150 - 450, iterations: Infinity, easing: 'ease-in-out' }));
                }
            }
            if (place) {
                try { place(el, node); } catch (e) { el.appendChild(node); }
            } else el.appendChild(node);
            p.node = node;
        }, this.DELAY);
        return p;
    },
    hide(p) {
        if (!p) return;
        clearTimeout(p.timer);
        for (const a of p.anims) { try { a.cancel(); } catch (e) { /* 忽略 */ } } // 无限循环的动画要显式取消
        if (p.node) p.node.remove();
    },
};

