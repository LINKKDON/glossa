rules.push(
    {
        id: 'threads', site: 'threads', name: 'threads',
        matcher: /^https:\/\/www\.threads\.(net|com)/,
        options: [
            opt('posts', '帖子', baseSelector('div[data-pressable-container=true][data-interactive-id]>div>div:last-child>div>div:has(span[dir=auto]):not(:has(div[role=button]))')),
        ],
    },
);

