const githubParagraphFilter = items => items.filter(i => {
    const names = [...new Set([...i.childNodes].map(n => n.nodeName))];
    return names.length > 1 || (names.length === 1 && names[0] === '#text');
});

// GitHub: 按段落/列表项/小标题/表格单元格翻译; 跳过编辑框预览等用户自己正在写的内容
// 表格单元格: 排除内嵌代码片段/建议修改(td.blob-code、td.blob-num)
const GH_BLOCKS = ':is(p, li:not(:has(p, ul, ol)), h1, h2, h3, h4, h5, h6, th:not(:has(p, ul, ol, pre)), td:not(.blob-code, .blob-num):not(:has(p, ul, ol, pre)))';
const GH_SKIP = 'form, .preview-content, .js-preview-body, table.highlight, .blob-wrapper, .js-suggested-changes-blob';
const githubFilter = items => githubParagraphFilter(items).filter(i => !i.closest(GH_SKIP));

// 只保留最外层: 容器与其内部元素都命中时只翻译容器, 且祖先已处理过的不再重复翻译
const outermost = items => items.filter(i =>
    !(i.parentElement && i.parentElement.closest('[data-' + MARK + ']')) && !items.some(o => o !== i && o.contains(i)));

// 提交说明正文: git 习惯硬换行(通常 72 列), 逐行翻译会把一句话拆碎; 先把同一段/同一条目里的折行拼回一句
// - 列表项: 段首、上一条也是列表项、或上一行以冒号结尾时才另起一条(避免「width\n- padding」这类续行被误拆), 保留嵌套缩进
// - 原样单独成行(不拼接、保留缩进): 比列表内容列多缩进 4 格以上的代码、$ 命令、> 引用、| 表格行、代码围栏、多处空格对齐的文本
// - 尾注(Signed-off-by、Cc、Fixes #12、BREAKING CHANGE 等): 从第一条起, 本段其余各行各自成行
const RE_COMMIT_ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+/;
const RE_COMMIT_KEEP = /^(?:>|\$\s|\||```)|[^\s.!?] {2,}\S.*[^\s.!?] {2,}\S/;
const RE_COMMIT_TRAILER = /^(?:[A-Z][A-Za-z]*(?:-[A-Za-z]+)+|Cc|Link|Bug|Fixes|Closes|Resolves|Refs?|BREAKING[ -]CHANGE):\s|^(?:Fixes|Closes|Resolves)\s+#\d+/;
const RE_CJK = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
function commitBodyText(e) {
    const out = [];
    let cur = null, prev = '', itemCol = 0, inList = false, inTrailers = false;
    const flush = () => { if (cur !== null) out.push(cur); cur = null; };
    for (const raw0 of baseTextGetter(e).replace(/\r/g, '').split('\n')) {
        const raw = raw0.replace(/\t/g, '    ').replace(/\s+$/, '');
        const line = raw.trim();
        if (!line) { flush(); out.push(''); prev = ''; itemCol = 0; inList = false; inTrailers = false; continue; }
        const indent = raw.length - raw.trimStart().length;
        const item = RE_COMMIT_ITEM.exec(raw);
        if (indent >= itemCol + 4 || RE_COMMIT_KEEP.test(line)) { flush(); out.push(raw); }
        else if (inTrailers || RE_COMMIT_TRAILER.test(line)) { flush(); out.push(line); inTrailers = true; }
        else if (item && (cur === null || inList || /[:：]$/.test(prev))) { flush(); cur = item[1] + line; itemCol = item[0].length; inList = true; }
        else if (cur === null) cur = line;
        else cur += (RE_CJK.test(cur.slice(-1)) && RE_CJK.test(line[0]) ? '' : ' ') + line; // 中日韩文字之间不加空格
        prev = line;
    }
    flush();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, ''); // 开头不用 trim: 首行是代码时要保留缩进
}
// 原文是 12px 等宽小字, 译文改用正文字体和 13px, 更易读
function commitBodySetter(options) {
    const span = baseTextSetter(options);
    if (span && span.style) {
        span.style.fontFamily = 'var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)';
        span.style.fontSize = '13px';
    }
    return span;
}
// 类名是 CSS Modules 生成的 commitMessageContainer__<哈希>, 按前缀锚定, 不做子串匹配
const GH_COMMIT = ':is([class^=commitMessageContainer_],[class*=" commitMessageContainer_"])';
// 提交列表(/commits、PR 的 Commits 页)的每一行; 展开后的说明与详情页是同一个组件
const GH_COMMIT_ROW = 'li[data-testid=commit-row-item]';
// 仓库首页「最新提交」点开详情后的说明; 同一 testid 也用在首页标题行和窄屏的标题上, 这两处空间不够, 不翻译
const GH_HOME_DESC = '[data-testid=latest-commit-html]';
const ghCommitBodyFilter = items => items.filter(i => !i.matches(GH_HOME_DESC) || !i.closest('[data-testid=latest-commit], .d-sm-none'));
// 提交列表标题的译文: h4 后面同一行还有徽章和「显示说明」按钮, 译文放在标题容器末尾, 不把按钮挤到下一行
const ghCommitListPlace = (el, span) => (el.closest('[data-listview-item-title-container]') || el.parentElement).append(span);

rules.push(
    {
        // 新版 Issue(React)、PR、Discussion、README 与 .md 文档、提交详情页的提交说明; 旧版 task-lists 表格结构已不再使用
        id: 'github', site: 'github', name: 'github',
        matcher: /^https:\/\/github\.com\//,
        options: [
            // Issue: bdi.markdown-title; Discussion: h1 .js-issue-title; PR(新版): h1 内类名带 markdownTitle__ 哈希后缀
            opt('title', '标题', baseSelector('bdi.markdown-title[data-testid=issue-title],h1 .markdown-title,h1 [class*=markdownTitle]', outermost), TITLE),
            opt('body', '正文与评论', baseSelector(`.markdown-body:not(article) ${GH_BLOCKS}`, githubFilter)),
            opt('docs', 'README与文档', baseSelector(`article.markdown-body ${GH_BLOCKS}`, githubFilter)),
            // 提交详情页(/commit/<sha>): 标题在 span.f5 里, 正文是 pre-wrap 纯文本 span.extended-commit-description-container
            opt('commit-title', '提交标题', baseSelector(`${GH_COMMIT} > span.f5`), TITLE),
            // 说明里常有代码/命令/尾注, 始终保留原文(不做替换); 详情页、提交列表里展开的说明、仓库首页最新提交的详情都算
            opt('commit-body', '提交说明', baseSelector(`${GH_COMMIT} .extended-commit-description-container,${GH_COMMIT_ROW} .extended-commit-description-container,${GH_HOME_DESC}`, ghCommitBodyFilter), { textGetter: commitBodyText, textSetter: commitBodySetter, noReplace: true }),
            // 提交列表的标题: h4 是行内元素且超出省略, 译文放在 h4 下方; 列表行会被复用, 走列表标题的复用检测
            listTitleOpt('commit-list-title', '提交列表标题', listTitleSelector(`${GH_COMMIT_ROW} h4`), ghCommitListPlace),
            // Trending(/trending): 每个仓库卡片里的一句介绍
            opt('trending', 'Trending 仓库介绍', baseSelector('article.Box-row > p.col-9')),
        ],
    },
);

