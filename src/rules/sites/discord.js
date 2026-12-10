rules.push(
    {
        id: 'discord', site: 'discord', name: 'discord聊天',
        matcher: /^https:\/\/((ptb|canary)\.)?discord\.com\/.+/,
        options: [
            opt('chat', '聊天内容', baseSelector('div[class*=messageContent]')),
        ],
    },
);

