// 类名被混淆的页面(Steam 新版商店页): 在容器内找直接含有较长文字的元素;
// 默认跳过链接/按钮(用户名、游戏时长等)和筛选器(label、下拉列表项里的说明文字)
// inside: 只取位于该选择器容器内的文字(如整张评测卡片是 [role=button] 时, 卡片本身不算要跳过的按钮)
// visibleOnly: 跳过 display:none 的元素(Steam 活动卡片的悬停层里有一份重复的摘要)
function ownTextOf(el) {
    return Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
}
// exclude: 额外的排除条件(如 Steam 评测里的 PC 配置)
function textBlockSelector(rootSelector, { minLen = 40, tags = 'div,p,span', allowLinks = false, inside = '', visibleOnly = false, exclude = null } = {}, extraSelector = '') {
    const extra = extraSelector ? baseSelector(extraSelector) : null;
    const skip = (allowLinks ? '' : 'a,') + '[role=button],button,label,[role=listitem],[role=dialog],[role=tooltip]';
    return () => {
        const out = [];
        for (const root of document.querySelectorAll(rootSelector)) {
            for (const el of root.querySelectorAll(tags)) {
                if (el.dataset[MARK] || claimed.has(el) || isOwnNode(el)) continue;
                if (el.parentElement && el.parentElement.closest('[data-' + MARK + ']')) continue; // 所在评测已翻译过: 不再单独翻译其中的剧透/小标题
                if (el.querySelector('[data-' + MARK + ']')) continue; // 内部已有翻译过的块: 外层再翻会把译文也读进去
                // inside 取 root 内最外层的匹配(卡片本身), 卡片里嵌套的 role=button(Read More、投票等)仍按按钮跳过
                let box = inside ? el.closest(inside) : null;
                while (box && box.parentElement) {
                    const up = box.parentElement.closest(inside);
                    if (!up || !root.contains(up)) break;
                    box = up;
                }
                if (inside && (!box || !root.contains(box))) continue; // 卡片必须在 root 内, root 外层的匹配不算
                const blocker = el.closest(skip);
                // 只看 root 内部的链接/按钮; root 本身或其外层(如整张活动卡片外的 role=button)不算
                if (blocker && blocker !== root && root.contains(blocker) && !(box && (blocker === box || blocker.contains(box)))) continue;
                if (ownTextOf(el).length < minLen) continue;
                if (exclude && exclude(el)) continue;
                if (visibleOnly && !el.getClientRects().length) continue;
                if (out.some(o => o.contains(el))) continue;
                out.push(el);
            }
        }
        return extra ? out.concat(extra()) : out;
    };
}

// Steam 社区评测卡片: 去掉卡片里的发布日期/抢先体验/免费获得等标记
const steamCardText = e => Array.from(e.childNodes)
    .filter(n => !(n.nodeType === 1 && n.matches('.date_posted,.early_access_review,.received_compensation')))
    .map(n => (n.nodeName === 'BR' ? '\n' : n.textContent)).join('').trim();

// 标题类元素: 只取第一个链接的文字(不含站点名等附加信息)
const firstLinkText = sel => e => { const a = e.querySelector(sel); return a ? a.textContent : ''; };

/* ---------- 长文按段落翻译 ---------- */
// 像 GitHub 那样每段译文紧跟在该段下面, 不再整块翻译后把译文堆在最底下:
// 段落/列表项/小标题等块级元素各算一段; 直接用 <br> 排版的文字(老式 BBCode: Nexus 模组描述、创意工坊、Steam 老游戏描述)
// 按空行(两个 <br>)或块级元素分段, 每段包进一个 span 再翻译; 单个 <br> 算段内换行
const PARA_CLASS = 'translate-para';
const BLOCK_TAGS = new Set(['DIV', 'P', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH',
    'BLOCKQUOTE', 'PRE', 'HR', 'IMG', 'IFRAME', 'VIDEO', 'FIGURE', 'SECTION', 'ARTICLE', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY', 'CENTER', 'FORM']);
const BLOCK_SEL = 'div,p,ul,ol,li,h1,h2,h3,h4,h5,h6,table,blockquote,pre,dl,details,section,article,center,[role=paragraph]';
const LEAF_SEL = 'p,li,h1,h2,h3,h4,h5,h6,dt,dd,td,th,summary,div,[role=paragraph]';
const PARA_BOUNDARY = 'pre,.bb_code,script,style,noscript,textarea,.bbc_spoiler_show'; // 分段时当作边界, 不并入段落
const PARA_SKIP = 'pre,.bb_code,script,style,noscript,textarea,.bbc_spoiler_show'; // 不翻译: 代码块、Nexus 剧透的「Show」按钮
const RE_SPOILER_LABEL = /^\s*Spoiler:?\s*$/i;
const hasWords = s => /\p{L}{2}/u.test(s || '');
const isBlankText = n => n.nodeType === 3 && !n.textContent.trim();
function lastSolid(nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) if (!isBlankText(nodes[i])) return nodes[i];
    return null;
}
// 是否含空行: 某个 <br> 前面(跳过空白文字)紧挨着另一个 <br>
function hasDoubleBr(el) {
    for (const br of el.getElementsByTagName('br')) {
        let p = br.previousSibling;
        while (p && isBlankText(p)) p = p.previousSibling;
        if (p && p.nodeName === 'BR') return true;
    }
    return false;
}
function wrapGroup(nodes) {
    let a = 0, b = nodes.length;
    while (a < b && (nodes[a].nodeName === 'BR' || isBlankText(nodes[a]))) a++;
    while (b > a && (nodes[b - 1].nodeName === 'BR' || isBlankText(nodes[b - 1]))) b--;
    const part = nodes.slice(a, b);
    if (!part.length || !hasWords(part.map(n => n.textContent).join(''))) return;
    const w = document.createElement('span');
    w.className = PARA_CLASS;
    part[0].parentNode.insertBefore(w, part[0]);
    w.append(...part);
}
// 容器的子树有变化(站点追加内容, 包括内层元素里追加)时才重新分段; 已包好的段落和译文节点都当作边界, 重复分段不会重复包裹
const splitSeen = new WeakMap();
const treeSize = el => el.childNodes.length + ':' + el.getElementsByTagName('*').length;
function splitParagraphs(box, depth = 0) {
    if (depth > 10 || (depth === 0 && splitSeen.get(box) === treeSize(box))) return;
    let group = [];
    const flush = () => { if (group.length) wrapGroup(group); group = []; };
    for (const node of Array.from(box.childNodes)) {
        if (node.nodeType === 3) { group.push(node); continue; }
        if (node.nodeType !== 1) { flush(); continue; } // 注释等: 当作边界
        if (node.classList.contains(NODE_CLASS) || node.classList.contains(PARA_CLASS) || node.matches(PARA_BOUNDARY)) { flush(); continue; }
        if (node.nodeName === 'BR') {
            const prev = lastSolid(group);
            if (prev && prev.nodeName === 'BR') flush(); else group.push(node);
            continue;
        }
        // 含块级元素或空行的子元素(也包括 <font>、<strong> 这类包住多段文字的行内元素)再往里拆;
        // Steam 新版的 role=paragraph 本身就是一段, 不拆(也避免改动 React 管理的节点)
        const isPara = node.getAttribute('role') === 'paragraph';
        if (!isPara && (node.querySelector(BLOCK_SEL) || hasDoubleBr(node))) { flush(); splitParagraphs(node, depth + 1); continue; }
        const inlineImg = node.tagName === 'IMG' && (node.matches('.emoticon,.emoji,[class*=emoticon],[class*=emoji]') || (node.height > 0 && node.height <= 40));
        if (isPara || (BLOCK_TAGS.has(node.tagName) && !inlineImg)) { flush(); continue; }
        group.push(node);
    }
    flush();
    if (depth === 0) splitSeen.set(box, treeSize(box));
}
function paragraphUnits(root, exclude, wrap = true) {
    if (wrap) splitParagraphs(root);
    const out = [];
    for (const el of root.querySelectorAll(LEAF_SEL + ',.' + PARA_CLASS)) {
        if (el.dataset[MARK] || claimed.has(el) || isOwnNode(el) || el.closest(PARA_SKIP)) continue;
        // 含块级子元素或已分好段的容器: 由里面的各段分别翻译
        if (!el.classList.contains(PARA_CLASS) && el.querySelector(BLOCK_SEL + ',.' + PARA_CLASS)) continue;
        const t = el.textContent;
        if (!hasWords(t) || RE_SPOILER_LABEL.test(t)) continue;
        if (exclude && exclude(el)) continue;
        out.push(el);
    }
    return out;
}
// roots: 正文容器的选择器, 或返回容器列表的函数; exclude: 额外不翻译的段落
// wrap: false 时不把零散文字包成段落(React 管理的节点被挪走后, 站点重新渲染会出错), 只翻译现成的段落/标题/列表项
function paragraphSelector(roots, exclude = null, { wrap = true } = {}) {
    const getRoots = typeof roots === 'function' ? roots : () => document.querySelectorAll(roots);
    return () => {
        const out = new Set();
        for (const root of getRoots()) {
            if (isOwnNode(root) || root.closest('[data-' + MARK + ']')) continue; // 整块已经翻译过的容器不再拆
            for (const el of paragraphUnits(root, exclude, wrap)) out.add(el);
        }
        return [...out];
    };
}

// 帖子正文、简介等长文: 容器里有段落/列表/小标题(或用空行分段)时逐段翻译; 只有一段文字时整块翻译
// wrap: false 用于 React 等前端框架渲染的正文: 只翻译现成的段落元素, 不移动站点节点
const hasLooseText = root => Array.from(root.childNodes).some(n => (n.nodeType === 3
    || (n.nodeType === 1 && !BLOCK_TAGS.has(n.tagName) && !n.matches('br,.' + NODE_CLASS) && !n.querySelector(BLOCK_SEL))) && hasWords(n.textContent));
function longTextSelector(css, { wrap = true, exclude = null } = {}) {
    return () => {
        const out = new Set();
        for (const root of document.querySelectorAll(css)) {
            if (root.dataset[MARK] || claimed.has(root) || isOwnNode(root) || (root.parentElement && root.parentElement.closest('[data-' + MARK + ']'))) continue;
            if (wrap && (root.querySelector(BLOCK_SEL) || hasDoubleBr(root))) splitParagraphs(root); // 只有一段的正文不改写 DOM
            // 没有分段, 或(不能包裹时)段落之外还有零散文字: 整块翻译(内部已有译文的不再整块读取)
            const split = !!root.querySelector(BLOCK_SEL + ',.' + PARA_CLASS);
            if (!split || (!wrap && hasLooseText(root))) {
                if (!root.querySelector('[data-' + MARK + ']')) { out.add(root); continue; }
                if (!split) continue; // 段落已部分译过(之后又冒出零散文字)时不再整块翻译, 继续逐段补译
            }
            for (const el of paragraphUnits(root, exclude, false)) out.add(el);
        }
        return [...out];
    };
}
const unionSelector = (...fns) => () => [...new Set(fns.flatMap(f => f()))];

