rules.push(
    {
        id: 'hn', site: 'hn', name: 'hacker news',
        matcher: /^https:\/\/news\.ycombinator\.com\//,
        options: [
            opt('title', '标题', baseSelector('span.titleline'), { textGetter: firstLinkText(':scope > a'), ...TITLE }),
            opt('body', '正文', longTextSelector('.toptext')),
            opt('comments', '评论', longTextSelector('.commtext')),
        ],
    },
);

