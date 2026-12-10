/* ============================ 语言检测(本地, 不再发送给第三方) ============================ */

const RE_HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const RE_KANA = /[\u3040-\u30ff\u31f0-\u31ff]/g;
const RE_HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g;
const RE_LETTER = /\p{L}/gu;
const TRAD_CHARS = new Set('這個們來時會說對還發經過問題關開點學國實現樣變話應麼將當從進動電給買聽體與無頭見長門車書東區義愛號灣藝歡錢產萬業處邊認識讓請謝氣歲員場報機導讀寫為網頁圖聯統麗陽陰際隊雙雜難靈須顯風飛飯館馬驗魚鳥麥黃齊龍龜歷屬');
const SIMP_CHARS = new Set('这个们来时会说对还发经过问题关开点学国实现样变话应么将当从进动电给买听体与无头见长门车书东区义爱号湾艺欢钱产万业处边认识让请谢气岁员场报机导读写为网页图联统丽阳阴际队双杂难灵须显风飞饭馆马验鱼鸟麦黄齐龙龟历属');
const countOf = (str, re) => (str.match(re) || []).length;
const RE_LATIN = /\p{Script=Latin}/gu;
const RE_LATIN_WORD = /\p{Script=Latin}+/gu;
const RE_HAN_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;

function detectLang(text) {
    const s = String(text || '');
    const letters = countOf(s, RE_LETTER);
    if (!letters) return 'none';
    // 拉丁字母按「单词」计数: 中文里夹带的代码、命令、产品名(如 TypeScript、npm install、config.yaml)
    // 一个单词就是十几个字母, 按字母算会把整段中文判成外文(GitHub 上尤其常见)
    const words = countOf(s, RE_LATIN_WORD);
    const units = letters - countOf(s, RE_LATIN) + words * 1.5;
    if (countOf(s, RE_KANA) / units > 0.05) return 'ja';
    if (countOf(s, RE_HANGUL) / units > 0.3) return 'ko';
    const han = countOf(s, RE_HAN);
    // 汉字很少、连成一段, 且英文单词较多时, 多半是英文句子里夹的人名/地名(如 visiting 北京大学), 要求更高比例;
    // 「fix: 修复 bug」「求 PR」这类短句英文单词少, 仍按中文处理
    const threshold = han < 6 && words > 3 && countOf(s, RE_HAN_RUN) < 2 ? 0.5 : 0.35;
    if (han && han / units >= threshold) {
        let trad = 0, simp = 0;
        for (const ch of s) {
            if (TRAD_CHARS.has(ch)) trad++;
            else if (SIMP_CHARS.has(ch)) simp++;
        }
        return trad > simp ? 'zh-tw' : 'zh';
    }
    return 'other';
}

function shouldSkip(text, rule = null) {
    const lang = detectLang(text);
    if (lang === 'none') return true;
    if (lang === 'zh') return siteSetting('enable_pass_lang', rule);
    if (lang === 'zh-tw') return siteSetting('enable_pass_lang_cht', rule);
    return false;
}

