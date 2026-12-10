rules.push(
    {
        id: '5ch', site: '5ch', name: '5ch评论',
        matcher: /^https?:\/\/([a-zA-Z0-9-]+\.)*5ch\.(net|io)\/.*/,
        options: [
            opt('title', '标题', baseSelector('#threadtitle,.thread_title'), { compact: true, title: true }),
            opt('body', '内容', baseSelector('.threadview_response_body,.post>.post-content')),
        ],
    },
);

