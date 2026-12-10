// YouTube 视频标题: 切换视频时标题元素被复用, 文字变了就撤掉旧译文重新翻译
const ytTitleText = e => { const s = e.querySelector('yt-formatted-string'); return s ? s.textContent.trim() : ''; };
function ytTitleSelector() {
    const out = [];
    for (const h of document.querySelectorAll('ytd-watch-metadata #title h1')) {
        const text = ytTitleText(h);
        if (h.dataset[MARK] && h.dataset.translateSrc !== text) {
            for (const n of h.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove();
            release(h);
        }
        if (text && !h.dataset[MARK] && !claimed.has(h)) { h.dataset.translateSrc = text; out.push(h); }
    }
    return out;
}
function ytTitleSetter(options) {
    // 请求期间已切到别的视频: 丢弃旧译文, 由下次扫描按新标题重新翻译
    if (ytTitleText(options.element) !== String(options.rawText || '').trim()) return;
    for (const n of options.element.querySelectorAll(':scope > .' + NODE_CLASS)) n.remove(); // 少数重试路径下同一标题可能收到两次结果
    baseTextSetter(options);
}

// YouTube: 新版卡片(yt-lockup-view-model)取 h3; 搜索结果/旧版卡片取 #video-title, 译文放在所在 h3 之后;
// h3 外层是横向 flex(搜索结果的 #title-wrapper 里标题和菜单按钮并排)时放到外层之后, 否则译文会挤到标题右边
const YT_LIST_TITLES = 'yt-lockup-view-model h3,ytd-video-renderer #video-title,ytd-compact-video-renderer #video-title,ytd-rich-grid-media #video-title,ytd-grid-video-renderer #video-title';
function ytListPlace(el, span) {
    let host = el.tagName === 'H3' ? el : el.closest('h3') || el;
    const p = host.parentElement;
    if (p) {
        const cs = getComputedStyle(p);
        if (/flex/.test(cs.display) && !cs.flexDirection.startsWith('column')) host = p;
    }
    host.after(span);
}

rules.push(
    {
        // 直播聊天: 独立页面或观看页里的聊天 iframe(/live_chat、/live_chat_replay)
        id: 'yt-livechat', site: 'youtube', name: 'youtube 直播聊天', label: '直播聊天',
        matcher: /^https:\/\/www\.youtube\.com\/live_chat/,
        options: [
            opt('chat', '聊天内容', baseSelector('yt-live-chat-text-message-renderer #message,yt-live-chat-paid-message-renderer #message'), { compact: true, chat: true }),
        ],
    },
    {
        // 必须放在桌面版通用规则之前: 通用规则也匹配 /shorts
        id: 'yt-shorts', site: 'youtube', name: 'youtube 短视频', label: 'Shorts 短视频',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/shorts/,
        options: [
            opt('comments', '评论区', baseSelector('#comment-content #content-text,.comment-content .comment-text,#content>#content-text'), { textSetter: expandSetter }),
        ],
    },
    {
        id: 'yt-community', site: 'youtube', name: 'youtube 社区', label: '社区帖子',
        matcher: /^https:\/\/(www|m)\.youtube\.com\/(.*?\/(community|posts)(\/|\?|$)|post\/)/,
        options: [
            opt('comments', '评论区', baseSelector('#post #content #content-text,#comment #content #content-text,#replies #content #content-text'), { textSetter: expandSetter }),
        ],
    },
    {
        // 首页、频道、订阅、搜索与观看页都用这条规则(列表标题到处都有); 社区帖子见上一条
        id: 'yt-desktop', site: 'youtube', name: 'youtube pc通用', label: '桌面版',
        matcher: /^https:\/\/www\.youtube\.com\/(?!embed\/)/, // 其他网站嵌入的播放器不处理
        options: [
            opt('title', '视频标题', ytTitleSelector, { textGetter: ytTitleText, textSetter: ytTitleSetter, ...TITLE, small: true }),
            listTitleOpt('list-titles', '列表与侧栏标题', listTitleSelector(YT_LIST_TITLES), ytListPlace),
            opt('comments', '评论区', baseSelector('#content>#content-text'), { textSetter: expandSetter }),
            opt('description', '视频简介', baseSelector('#expanded>.ytd-text-inline-expander>.yt-core-attributed-string,#description-inline-expander #expanded>yt-attributed-string>.ytAttributedStringHost'), { textSetter: expandSetter, noReplace: true }),
        ],
    },
    {
        // 移动版(m.youtube.com): 首页/搜索/观看页都用这条规则; Shorts 与社区帖子见前面的规则
        // 标题是单行省略的 h2、列表标题是卡片里的 h3, 都按列表标题处理: 译文另起一行放在标题之后, 切换视频后自动换成新标题的译文
        id: 'yt-mobile', site: 'youtube', name: 'youtube mobile通用', label: '移动版',
        matcher: /^https:\/\/m\.youtube\.com\/(?!embed\/)/,
        options: [
            listTitleOpt('title', '视频标题', listTitleSelector('h2.ytVideoMetadataViewModelTitle'), (el, span) => el.after(span)),
            listTitleOpt('list-titles', '列表标题', listTitleSelector('h3.media-item-headline'), (el, span) => el.after(span)),
            opt('comments', '评论区', baseSelector('p.YtmCommentRendererText,.comment-text.user-text')),
            opt('description', '视频简介', longTextSelector('ytm-expandable-video-description-body-renderer .ytAttributedStringWhiteSpacePreWrap,.slim-video-metadata-description', { wrap: false })),
        ],
    },
);

