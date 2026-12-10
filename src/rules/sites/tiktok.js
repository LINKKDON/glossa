rules.push(
    {
        id: 'tiktok', site: 'tiktok', name: 'tiktok评论',
        matcher: /^https:\/\/www\.tiktok\.com/,
        options: [
            opt('comments', '评论区', baseSelector('p[data-e2e|=comment-level]')),
        ],
    },
);

