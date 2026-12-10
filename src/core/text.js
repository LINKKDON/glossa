/* ============================ 文本工具 ============================ */

const URL_RE = /(https?|ftp|file):\/\/[-A-Za-z0-9+&@#/%?=~_|!:,.;]+[-A-Za-z0-9+&@#/%=~_|]/g;
function urlFilter(text) { return text.replace(URL_RE, ''); }

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
function decodeEntities(str) {
    return String(str).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+)[;；]/gi, (m, e) => {
        if (e[0] === '#') {
            const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            try { return String.fromCodePoint(code); } catch (err) { return m; }
        }
        const v = NAMED_ENTITIES[e.toLowerCase()];
        return v === undefined ? m : v;
    });
}

function htmlToText(html) {
    return decodeEntities(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim();
}

function lastMatchIndex(str, re) {
    let idx = -1;
    for (const m of str.matchAll(re)) idx = m.index;
    return idx;
}

// 长文本按 换行 > 句末标点 > 空白/逗号 的优先级切分; 各段直接拼接即为原文
function splitText(text, max) {
    if (text.length <= max) return [text];
    const parts = [];
    let rest = text;
    while (rest.length > max) {
        const win = rest.slice(0, max);
        const minCut = Math.floor(max * 0.3);
        let cut = win.lastIndexOf('\n');
        if (cut < minCut) cut = lastMatchIndex(win, /[.!?。！？;；]/g);
        if (cut < minCut) cut = lastMatchIndex(win, /[\s,，、]/g);
        if (cut < minCut) {
            cut = max - 1;
            if (/[\uD800-\uDBFF]/.test(rest[cut])) cut--;
        }
        parts.push(rest.slice(0, cut + 1));
        rest = rest.slice(cut + 1);
    }
    if (rest) parts.push(rest);
    return parts;
}

function joinChunks(chunks, results) {
    return results.map((r, i) => (chunks[i].endsWith('\n') && !String(r).endsWith('\n') ? r + '\n' : r)).join('').trim();
}

