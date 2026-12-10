rules.push(
    {
        id: 'reddit-old', site: 'reddit', name: 'reddit旧版', label: '旧版 old.reddit',
        matcher: /^https:\/\/old\.reddit\.com(\/|$)/,
        options: [
            opt('title', '帖子标题', baseSelector('.thing.link p.title'), { textGetter: firstLinkText('a.title'), ...TITLE }),
            opt('body', '帖子内容', longTextSelector('.thing.link .usertext-body > div.md')),
            opt('comments', '评论区', longTextSelector('.thing.comment .usertext-body > div.md')),
        ],
    },
    {
        id: 'reddit', site: 'reddit', name: 'reddit通用', label: '新版',
        matcher: /^https:\/\/((www|sh)\.)?reddit\.com(\/|$)/, // old.reddit.com 见上一条规则
        options: [
            // 信息流里标题是链接: 不做替换, 否则点击只会切换原文而无法跳转(与旧版一致)
            opt('title', '帖子标题', baseSelector('*[slot=title][id|=post-title]'), TITLE),
            opt('body', '帖子内容', longTextSelector('div[slot=text-body]>div>div[id*=-post-rtjson-content]', { wrap: false })),
            // 评论外层 #t1_xxx-comment-rtjson-content 包着内层 #t1_xxx-post-rtjson-content, 只取外层避免重复翻译
            opt('comments', '评论区', longTextSelector('div[slot=comment][id$=-comment-rtjson-content]', { wrap: false })),
        ],
    },
);

