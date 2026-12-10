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

rules.push(
    {
        // 新版 Issue(React)、PR、Discussion、README 与 .md 文档; 旧版 task-lists 表格结构已不再使用
        id: 'github', site: 'github', name: 'github',
        matcher: /^https:\/\/github\.com\//,
        options: [
            // Issue: bdi.markdown-title; Discussion: h1 .js-issue-title; PR(新版): h1 内类名带 markdownTitle__ 哈希后缀
            opt('title', '标题', baseSelector('bdi.markdown-title[data-testid=issue-title],h1 .markdown-title,h1 [class*=markdownTitle]', outermost), TITLE),
            opt('body', '正文与评论', baseSelector(`.markdown-body:not(article) ${GH_BLOCKS}`, githubFilter)),
            opt('docs', 'README与文档', baseSelector(`article.markdown-body ${GH_BLOCKS}`, githubFilter)),
        ],
    },
);

