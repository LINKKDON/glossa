rules.push(
    {
        id: 'twitch', site: 'twitch', name: 'twitch聊天',
        matcher: /^https:\/\/(www\.|m\.)?twitch\.tv\//,
        options: [
            opt('chat', '聊天内容', baseSelector('[data-a-target="chat-line-message-body"]'), { compact: true, chat: true }),
        ],
    },
);

