rules.push(
    {
        id: 'quora', site: 'quora', name: 'quora通用',
        matcher: /^https:\/\/www\.quora\.com/,
        options: [
            opt('title', '标题', baseSelector('.puppeteer_test_question_title>span>span'), {
                title: true,
                textSetter: options => {
                    const host = options.element.parentNode && options.element.parentNode.parentNode;
                    unclamp(host);
                    baseTextSetter(options);
                },
            }),
            opt('body', '帖子内容', longTextSelector('div.q-text>span>span.q-box:has(p.q-text),div.q-box>div.q-box>div.q-text>span.q-box:has(p.q-text)', { wrap: false })),
        ],
    },
);

