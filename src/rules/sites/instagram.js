rules.push(
    {
        id: 'instagram', site: 'instagram', name: 'instagram评论',
        matcher: /^https:\/\/www\.instagram\.com/,
        options: [
            opt('comments', '评论区', baseSelector('li>div>div>div>div>span[dir=auto]')),
        ],
    },
);

