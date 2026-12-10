/* ============================ 翻译引擎 ============================ */
// 每个引擎: translate(text) -> Promise<string>; 支持批量的引擎另有 translateBatch(texts) -> Promise<string[]>
// maxChars: 单段最大长度(超长自动切分); batchSize / batchChars: 批量请求的条数与总字数上限

function defineEngine(engine) {
    if (!engine.translate && engine.translateBatch) engine.translate = text => engine.translateBatch([text]).then(list => list[0]);
    return engine;
}

function formBody(obj) { return new URLSearchParams(obj).toString(); }

