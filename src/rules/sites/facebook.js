// 延迟到下一轮事件循环插入(等站点自身渲染完成); 异步回调中的异常需要单独捕获
const deferredSetter = options => setTimeout(() => {
    if (!options.element.isConnected) return;
    try { baseTextSetter(options); } catch (err) { console.warn('[Glossa] 插入译文失败', err); }
}, 0);

rules.push(
    {
        id: 'facebook', site: 'facebook', name: 'facebook通用',
        matcher: /^https:\/\/www\.facebook\.com\/.+/,
        options: [
            opt('posts', '帖子内容', baseSelector('div[data-ad-comet-preview=message],div[role=article] div[id]'), { textSetter: deferredSetter }),
            opt('comments', '评论区', baseSelector('div[role=article] div>span[dir=auto][lang]'), { textSetter: deferredSetter }),
        ],
    },
);

