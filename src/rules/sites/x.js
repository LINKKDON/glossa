const twitterOptions = () => [
    opt('tweet', '推文', baseSelector('div[dir="auto"][lang]'), { textSetter: clampFreeSetter }),
    opt('note', '背景信息', baseSelector('div[data-testid=birdwatch-pivot]>div[dir=ltr]'), { textSetter: clampFreeSetter }),
];

rules.push(
    {
        id: 'twitter', site: 'x', name: '推特通用', label: 'twitter.com',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*twitter\.com(\/|$)/,
        options: twitterOptions(),
    },
    {
        id: 'x', site: 'x', name: 'x通用', label: 'x.com',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*x\.com(\/|$)/,
        options: twitterOptions(),
    },
);

