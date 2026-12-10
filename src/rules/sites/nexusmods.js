// 模组列表卡片的简介: 原文限 4 行并裁剪, 译文放在简介之后; 外层是 divide-y 容器(子元素之间画分隔线), 去掉译文上方的分隔线, 让它和原文连在一起
// 原文是 12px 小字, 译文与原文同字号(默认的 0.82em 按外层 16px 算会比原文还大)
const nexusSummaryPlace = (el, span) => {
    span.style.borderTopWidth = '0';
    span.style.paddingTop = '0.25em';
    try { span.style.fontSize = getComputedStyle(el).fontSize; } catch (e) { /* 忽略 */ }
    el.after(span);
};

rules.push(
    {
        id: 'nexus-forums', site: 'nexusmods', name: 'nexusmods论坛', label: '论坛',
        matcher: /^https:\/\/forums\.nexusmods\.com\//,
        options: [
            opt('title', '帖子标题', baseSelector('h1.ipsType_pageTitle,h1.ipsTitle'), { compact: true, title: true }),
            opt('body', '帖子内容', paragraphSelector('[data-role="commentContent"]')),
        ],
    },
    {
        id: 'nexus-mods', site: 'nexusmods', name: 'nexusmods', label: '模组页',
        matcher: /^https:\/\/(www\.)?nexusmods\.com\//,
        options: [
            opt('title', '模组标题', baseSelector('#pagetitle > h1'), { ...TITLE, small: true }),
            // 模组列表(新版 data-e2eid, 旧版 .tile-name)
            listTitleOpt('list-titles', '模组列表标题', listTitleSelector('[data-e2eid="mod-tile-title"],.mod-tile .tile-name a'), (el, span) => el.after(span)),
            // 卡片会随翻页、筛选被复用, 沿用列表标题的复用检测; 不受「翻译标题」开关控制
            opt('list-summary', '模组列表简介', listTitleSelector('[data-e2eid="mod-tile-summary"]'), { textGetter: listTitleText, textSetter: listTitleSetter(nexusSummaryPlace), pendingPlace: nexusSummaryPlace, noReplace: true }),
            opt('summary', '模组简介', longTextSelector('.container.tab-description > p')),
            opt('description', '模组描述', paragraphSelector('.mod_description_container')),
            opt('comments', '评论', baseSelector('.comment-content-text')),
        ],
    },
);

