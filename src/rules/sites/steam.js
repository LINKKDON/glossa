// Steam 新版活动详情/新闻(React 渲染, 类名是哈希): role=paragraph 段落和 BB_ 开头的小标题/格式类所在的最外层容器就是正文
function steamEventBodies(scopeSel) {
    return () => {
        const set = new Set();
        for (const scope of document.querySelectorAll(scopeSel)) {
            for (const el of scope.querySelectorAll('[role=paragraph],[class*="BB_"]')) {
                if (el.parentElement && !isOwnNode(el)) set.add(el.parentElement);
            }
        }
        const list = [...set];
        return list.filter(r => !list.some(o => o !== r && o.contains(r)));
    };
}
// 活动标题是只含文字的 a[role=button](「点赞」「分享」等按钮里还有图标); 标题旁的灰色摘要是同级的纯文字 div
// 只取与正文同在一个活动容器里的按钮(往上 6 层内能找到正文), 新闻页的「加载更多」、筛选标签等不算
// 日期行: Mon, Dec 9 / December 9, 2026 @ 10:00am / 9 Dec / 9. Dezember 2026 / 2026年12月9日 / 12월 9일 / 2026-12-09
// 日期后只允许跟可选的星期与时间, 不能跟其他文字(避免把「12月9日更新：…」之类的标题当成日期)
const RE_DATE_LINE = (() => {
    const ampm = String.raw`(?:\s*[aApP]\.?[mM]\.?)?`;
    const tz = String.raw`(?:\s*\p{Lu}{2,5}(?:[+-]\d{1,2}(?::?\d{2})?)?)?`;
    const enTime = String.raw`(?:(?:\s*@\s*\d{1,2}(?::\d{2})?|,?\s+\d{1,2}:\d{2})${ampm}${tz})?`;
    const bareTime = String.raw`\d{1,2}(?::\d{2})?${ampm}${tz}`;
    const cjkTime = String.raw`(?:\s*(?:上午|下午|午前|午後|오전|오후)?\s*\d{1,2}:\d{2}(?::\d{2})?${ampm}${tz})?`;
    const weekday = String.raw`(?:\s*[(（]?(?:(?:周|星期)[一二三四五六日天]|[月火水木金土日](?:曜日?)?|[월화수목금토일](?:요일)?)[)）]?)?`;
    const enDate = String.raw`(?:\p{L}{2,9}\.?,?\s+)?(?:\p{L}{3,9}\.?\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}\.?\s+\p{L}{3,9}\.?(?:\s+\d{4})?)`;
    // 活动时间段: Dec 9 @ 10:00am - Dec 16 @ 10:00am PST / Dec 9 @ 10:00am - 12:00pm
    const enRange = String.raw`(?:\s*[-–—~～]\s*(?:${enDate}${enTime}|${bareTime}))?`;
    const numDate = String.raw`(?:\d{4}\s*[年년]\s*)?\d{1,2}\s*[月월]\s*\d{1,2}\s*[日일]|\d{4}[./-]\d{1,2}[./-]\d{1,2}`;
    const re = new RegExp(`^(?:${enDate}${enTime}${enRange}|(?:${numDate})${weekday}${cjkTime})$`, 'u');
    // 日期行不会很长; 先合并空白, 避免长空白串上的多余回溯
    return { test: s => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length <= 80 && re.test(t); } };
})();
// 栏目标题行: 「XX 的更多活动」(.EventSectionTitle) 与同一行的「查看全部」按钮
const isSectionHeader = a => !!(a.parentElement && a.parentElement.querySelector(':scope > .EventSectionTitle'));
function nearEventBody(a) {
    let p = a.parentElement;
    for (let i = 0; i < 6 && p; i++, p = p.parentElement) if (p.querySelector('[role=paragraph],[class*="BB_"]')) return true;
    return false;
}
function steamEventTitles(scopeSel) {
    const textOnly = el => !el.querySelector(':scope > :not(.' + NODE_CLASS + ')');
    return () => {
        const out = new Set();
        for (const scope of document.querySelectorAll(scopeSel)) {
            for (const a of scope.querySelectorAll('a[role=button]')) {
                if (ownTextOf(a).length < 4 || !textOnly(a) || a.closest('#global_header,.responsive_header,#footer') || !nearEventBody(a) || isSectionHeader(a)) continue;
                const subs = Array.from(a.parentElement ? a.parentElement.children : [])
                    .filter(d => d !== a && d.tagName === 'DIV' && ownTextOf(d).length >= 20 && textOnly(d) && !RE_DATE_LINE.test(ownTextOf(d)));
                for (const el of [a, ...subs]) if (!el.dataset[MARK] && !claimed.has(el) && !isOwnNode(el)) out.add(el);
            }
        }
        return [...out];
    };
}
const STEAM_MODAL = '.FullModalOverlay .ModalOverlayContent.active';
// 请求期间标题被原地改成另一篇: 丢弃旧译文, 由下次扫描按新标题重新翻译
function steamTitleSetter(options) {
    const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (norm(ownTextOf(options.element)) !== norm(options.rawText)) return;
    baseTextSetter(options);
}
function steamNewsPageTitle() {
    const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const free = el => !el.dataset[MARK] && !claimed.has(el) && !isOwnNode(el);
    const clear = el => { for (const n of el.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove(); release(el); };
    let found = null, missUrl = '', missSince = 0;
    return () => {
        if (!/\/news\/app\/\d+\/view\//.test(location.pathname)) { missUrl = ''; return []; } // 离开新闻页: 回来时重新计时
        // 网页标题是「游戏名 - 新闻标题 - Steam 新闻」; 游戏名本身可能带「 - 」, 所以把每个后缀都当候选
        const parts = document.title.split(' - ');
        if (parts.length > 2 && /steam/i.test(parts[parts.length - 1])) parts.pop();
        const wants = new Set();
        for (let k = 1; k < parts.length; k++) { const w = norm(parts.slice(k).join(' - ')); if (w.length >= 4) wants.add(w); }
        if (!wants.size) return [];
        // 已找到: 只比较文字(不比较网址, 改 hash/query 不重译), 不再遍历整页
        if (found && found.isConnected) {
            const cur = norm(ownTextOf(found));
            if (wants.has(cur)) {
                if (found.dataset[MARK] && found.dataset.translateSrc !== cur) clear(found); // 节点被原地改成另一篇的标题: 旧译文作废
                found.dataset.translateSrc = cur;
                return free(found) ? [found] : []; // 被撤销标记(冷却、关闭后重开)时重新交给扫描器
            }
            if (found.dataset[MARK]) clear(found); // 站内跳到另一篇: 清掉上一篇的译文再重新找
        }
        if (found) { missUrl = location.href; missSince = Date.now(); } // 已找到的标题失效(重渲染、站内跳转): 重新计时查找
        found = null;
        // 找不到时最多找 20 秒(页面加载期间), 之后同一页面不再遍历整页
        if (missUrl !== location.href) { missUrl = location.href; missSince = Date.now(); }
        if (Date.now() - missSince > 20000) return [];
        const bodies = steamEventBodies('body')(); // 正文里的小标题(如「Patch Notes」)不算
        let best = null, bestLen = 0;
        for (const el of document.querySelectorAll('div')) {
            if (el.querySelector(':scope > :not(.' + NODE_CLASS + ')')) continue; // 只要纯文字 div
            const t = norm(ownTextOf(el));
            if (t.length <= bestLen || !wants.has(t)) continue;
            if (!el.getClientRects().length || el.closest('.OtherEventsCtn,#global_header,.responsive_header,#footer')) continue; // 跳过隐藏副本
            if (bodies.some(b => b.contains(el))) continue;
            best = el; bestLen = t.length;
        }
        if (!best) return [];
        found = best;
        best.dataset.translateSrc = norm(ownTextOf(best));
        return free(best) ? [best] : [];
    };
}


// Steam 评测里的「评测者的 PC 配置」(系统/CPU/显卡/内存)不翻译:
// 配置块以「Reviewer's PC Specs:」「评测者的 PC 配置：」小标题开头, 各行带 RAM/VRAM 容量
// 配置行必须短且以「RAM: 16 GB」这类容量结尾, 正文里顺带提到配置的评测仍要翻译
const RE_SPECS_HEAD = /\bPC\b[^:：]{0,20}[:：]\s*$|配置\s*[:：]\s*$/i;
const RE_SPECS_LINE = /(\bV?RAM|内存|显存)\s*[:：]\s*\d+(\.\d+)?\s*[KMGT]i?B\s*$/i;
function isSteamSpecs(el) {
    const t = ownTextOf(el);
    if (t.length < 120 && RE_SPECS_LINE.test(t)) return true;
    const head = el.parentElement && el.parentElement.firstElementChild;
    if (!head || head === el) return false;
    const h = (head.textContent || '').trim();
    return h.length < 40 && RE_SPECS_HEAD.test(h);
}

// 创意工坊标题: 标题栏是固定高度, 译文另起一行时撑开标题栏, 避免和下面的内容重叠
function workshopTitleSetter(options) {
    baseTextSetter(options);
    const header = options.element.closest('.workshopItemDetailsHeader');
    if (header) { header.style.setProperty('height', 'auto'); header.style.setProperty('min-height', '44px'); }
}

// 创意工坊浏览页(新版, 类名混淆): 标题是放在单行省略容器里的物品链接, 译文放在该容器之后(容器固定一行高并裁剪);
// 旧版 .workshopItemTitle 由「创意工坊标题」处理
const ellipsisMemo = new WeakMap(); // 每次扫描都会检查所有未处理的物品链接, 缓存 getComputedStyle 的结果
function isEllipsisBox(p) {
    const v = ellipsisMemo.get(p);
    if (v === true) return true;
    if (v && Date.now() - v < 3000) return false;
    const r = getComputedStyle(p).textOverflow === 'ellipsis';
    ellipsisMemo.set(p, r ? true : Date.now());
    return r;
}
const workshopListFilter = el => /\/workshop/.test(location.pathname) && !el.querySelector('img,.workshopItemTitle')
    && !!el.parentElement && isEllipsisBox(el.parentElement);

rules.push(
    {
        id: 'steam-store', site: 'steam', name: 'steam商店评测', label: '商店',
        matcher: /^https:\/\/store\.steampowered\.com\/app\//,
        options: [
            opt('snippet', '简介', baseSelector('.game_description_snippet')),
            // 按段落/列表项/小标题逐段翻译, 老游戏用 <br> 排版的纯文本按空行分段; 另含抢先体验说明; 开头的「About This Game」不翻译
            opt('about', '关于此游戏', paragraphSelector('#game_area_description,#devnotes_expander', el => el.matches('#game_area_description > h2:first-child'))),
            // 活动卡片整体是链接: 只取标题与摘要(div), 日期(span)和 NEWS 标签不翻译
            opt('events', '近期活动与公告', textBlockSelector('[data-featuretarget="events-row"] a.OtherEvents_EventCtn', { minLen: 6, tags: 'div', allowLinks: true, visibleOnly: true }), { compact: true, noReplace: true }),
            // 新版评测卡片整体是 [role=button]: 只取卡片内文字, 卡片外的「显示 N 篇符合筛选条件的评测」和筛选说明不取
            // 评测者的 PC 配置不翻译
            opt('reviews', '用户评测', textBlockSelector('[data-featuretarget="appreviews"]', { minLen: 40, inside: '[role=button]', exclude: isSteamSpecs }, '.review_box .content')),
            // 点开活动卡片后的详情弹窗(可上下滚动浏览多条活动): 标题、摘要、正文逐段翻译
            opt('event-title', '活动详情标题', steamEventTitles(STEAM_MODAL), TITLE),
            opt('event-body', '活动详情', paragraphSelector(steamEventBodies(STEAM_MODAL), null, { wrap: false }), { noReplace: true }),
        ],
    },
    {
        // 「查看所有更新」的新闻页与单篇新闻页: 结构与活动详情弹窗相同
        id: 'steam-news', site: 'steam', name: 'steam新闻', label: '新闻与公告',
        matcher: /^https:\/\/store\.steampowered\.com\/news\//,
        options: [
            opt('title', '新闻标题', unionSelector(steamEventTitles('body'), steamNewsPageTitle()), { textSetter: steamTitleSetter, ...TITLE }),
            opt('body', '新闻正文', paragraphSelector(steamEventBodies('body'), null, { wrap: false }), { noReplace: true }),
        ],
    },
    {
        id: 'steam-community', site: 'steam', name: 'steam社区', label: '社区（评测 / 创意工坊 / 讨论）',
        matcher: /^https:\/\/steamcommunity\.com\//,
        options: [
            opt('reviews', '用户评测', unionSelector(baseSelector('.apphub_CardTextContent'), longTextSelector('#ReviewText')), { textGetter: steamCardText }),
            opt('workshop-title', '创意工坊标题', baseSelector('.workshopItemTitle'), { textSetter: workshopTitleSetter, ...TITLE, small: true }),
            listTitleOpt('workshop-list', '创意工坊列表标题', listTitleSelector('a[href*="/sharedfiles/filedetails/?id="]', workshopListFilter), (el, span) => el.parentElement.after(span)),
            // 模组描述与指南简介都是 #highlightContent; 指南各小节是 .subSectionDesc
            opt('workshop-desc', '创意工坊描述', paragraphSelector('.workshopItemDescription,#highlightContent,.subSectionDesc')),
            opt('discussion-title', '讨论标题', baseSelector('.forum_op .topic'), { compact: true, title: true }),
            opt('comments', '留言与讨论', unionSelector(longTextSelector('.commentthread_comment_text'), longTextSelector('.forum_op .content'))),
        ],
    },
);

