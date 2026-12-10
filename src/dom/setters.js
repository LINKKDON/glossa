// 译文前的引擎小标签用英文短名: 必应翻译 → Bing, 有道翻译mobile → Youdao; 多引擎分段时逐个转换
const ENGINE_LABEL = {
    '必应翻译': 'Bing', '谷歌翻译': 'Google', '有道翻译mobile': 'Youdao', '彩云小译': 'Caiyun',
    [AI_ENGINE]: 'LLM',
};
const shortOne = name => ENGINE_LABEL[name]
    || String(name || '').replace(/（.*?）|\(.*?\)/g, '').replace(/mobile$|\s*API$/i, '').replace(/翻译$/, '').trim() || name;
const shortEngine = name => String(name || '').split(' + ').map(shortOne).join(' + ');
// 面板下拉框和悬停提示里的引擎名(存储键仍是原名)
const engineDisplay = name => (name === AI_ENGINE ? 'LLM 翻译' : name);

function engineBadge(name) {
    const b = document.createElement('span');
    b.className = NODE_CLASS;
    b.dataset[MARK] = 'processed';
    b.textContent = shortEngine(name);
    b.title = String(name || '').split(' + ').map(engineDisplay).join(' + ');
    b.style.cssText = 'display:inline-block;font-size:0.72em;line-height:1.35;padding:0 0.35em;margin-right:0.45em;border:1px solid currentColor;border-radius:0.3em;opacity:0.7;vertical-align:0.08em;user-select:none;white-space:nowrap;letter-spacing:0.02em';
    return b;
}

let bulkRetry = false; // 「重试失败项」批量重试时只重置一次失败记录
function retryElement(element, spanNode) {
    spanNode.remove();
    release(element);
    silentRetries.delete(element);
    if (!bulkRetry) Translator.resetFailures(); // 手动重试不受冷却限制
    Scanner.schedule();
}

function baseTextSetter({ element, translatorName, text, rawText, rule, option, error }) {
    const replace = !error && !option.noReplace && optionSetting('replace_translate', rule, option); // 链接类标题不做替换, 否则链接失效
    const showInfo = optionSetting('show_info', rule, option);
    const compact = !!option.compact; // 聊天/标题: 译文紧跟原文
    const spanNode = document.createElement('span');
    spanNode.className = NODE_CLASS;
    spanNode.dataset[MARK] = 'processed';
    // 非替换: 译文另起一行并稍微淡化, 与原文区分; 普通内容左侧再加细线、字号略小, compact 只换行; 替换模式保持行内原样
    spanNode.style.cssText = replace ? 'white-space:pre-wrap'
        : compact ? 'display:block;white-space:pre-wrap;margin-top:0.15em;opacity:0.78' + (option.small ? ';font-size:0.7em;font-weight:normal;line-height:1.4' : '')
        : 'display:block;white-space:pre-wrap;margin-top:0.4em;padding-left:0.6em;border-left:2px solid rgba(128,128,128,0.35);opacity:0.8;font-size:0.95em';
    const fill = body => {
        spanNode.replaceChildren();
        if (showInfo) spanNode.append(engineBadge(translatorName));
        spanNode.append(body);
    };
    const stop = ev => { ev.preventDefault(); ev.stopPropagation(); };

    if (error) {
        const brief = error.length > 40 ? error.slice(0, 40) + '…' : error; // 完整原因放在悬停提示里
        fill(`翻译出错：${brief}（点击重试）`);
        spanNode.title = error;
        spanNode.dataset.translateError = '1'; // 面板「重试失败项」据此批量重试
        spanNode.style.cursor = 'pointer';
        spanNode.style.opacity = '0.7';
        spanNode.addEventListener('click', ev => { stop(ev); retryElement(element, spanNode); });
        element.appendChild(spanNode);
    } else if (replace) {
        // 替换模式: 保留原节点(链接/@/表情不丢失), 点击译文切换原文
        const originals = Array.from(element.childNodes);
        fill(text || '翻译异常');
        spanNode.title = rawText + '\n\n（点击切换原文）';
        spanNode.style.cursor = 'pointer';
        const back = document.createElement('span');
        back.className = NODE_CLASS;
        back.dataset[MARK] = 'processed';
        back.textContent = ' [译]';
        back.style.cssText = 'cursor:pointer;opacity:0.6;font-size:0.85em';
        back.title = '点击切换译文';
        spanNode.addEventListener('click', ev => { stop(ev); element.replaceChildren(...originals, back); });
        back.addEventListener('click', ev => { stop(ev); element.replaceChildren(spanNode); });
        element.replaceChildren(spanNode);
    } else {
        fill(text || '翻译异常');
        element.appendChild(spanNode);
    }
    unclamp(element);
    return spanNode;
}

// 推特/X 类: 移除行数限制(译文本身已是块状显示)
function clampFreeSetter(options) {
    unclamp(options.element);
    baseTextSetter(options);
}

// YouTube 类: 展开被折叠的评论/简介
function expandSetter(options) {
    baseTextSetter(options);
    const el = options.element;
    const hosts = [el.parentNode && el.parentNode.parentNode, el.closest && el.closest('ytd-expander,#expander')];
    for (const host of new Set(hosts)) {
        try { if (host && host.removeAttribute) host.removeAttribute('collapsed'); } catch (e) { /* 忽略 */ }
    }
}

