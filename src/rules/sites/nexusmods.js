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
            opt('summary', '模组简介', longTextSelector('.container.tab-description > p')),
            opt('description', '模组描述', paragraphSelector('.mod_description_container')),
            opt('comments', '评论', baseSelector('.comment-content-text')),
        ],
    },
);

