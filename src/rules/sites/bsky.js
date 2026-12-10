rules.push(
    {
        id: 'bsky', site: 'bsky', name: 'bsky',
        matcher: /^https:\/\/bsky\.app/,
        options: [
            opt('feed', '主页帖子', baseSelector('div[dir=auto][data-testid=postText]')),
            opt('thread', '内容帖子与回复', baseSelector('div[data-testid^="postThreadItem-by"] div[dir=auto][data-word-wrap]')),
        ],
    },
);

