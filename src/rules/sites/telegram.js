rules.push(
    {
        id: 'telegram-new', site: 'telegram', name: 'telegram聊天新', label: '新版网页',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/(a|z)\//,
        options: [
            opt('chat', '聊天内容', baseSelector('p.text-content[dir=auto],div.text-content'), {
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className).map(item => (item.nodeName === 'BR' ? '\n' : item.textContent)).join(''),
            }),
        ],
    },
    {
        id: 'telegram-legacy', site: 'telegram', name: 'telegram聊天', label: '旧版网页',
        matcher: /^https:\/\/([a-zA-Z0-9-]+\.)*telegram\.org\/.+/,
        options: [
            opt('chat', '聊天内容', baseSelector('div.message[dir=auto],div.im_message_text'), {
                textGetter: e => Array.from(e.childNodes).filter(item => !item.className || item.className === 'translatable-message').map(item => item.nodeValue || item.innerText || '').join(' '),
            }),
        ],
    },
);

