/* ============================ 控制面板(仅顶层页面, closed Shadow DOM, 不使用 innerHTML) ============================ */

function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k in el) el[k] = v;
        else el.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null) el.append(c);
    return el;
}

// 面板样式: 放在 closed Shadow DOM 里, 不受页面样式影响; 跟随系统深色模式
const PANEL_CSS = `
.mask{display:none;position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.35);justify-content:center;align-items:center;visibility:visible;
 font:14px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:left;letter-spacing:normal;text-transform:none;
 white-space:normal;word-spacing:normal;text-shadow:none;direction:ltr;font-style:normal;text-indent:0}
.card{--bg:#fff;--fg:#1f2328;--muted:#656d76;--line:#e5e7eb;--soft:#f4f5f7;--accent:#2563eb;--warn:#c2410c;--bad:#dc2626;--ok:#16a34a;color-scheme:light;
 width:min(400px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);overflow:hidden}
@media (prefers-color-scheme:dark){.card{--bg:#1f2329;--fg:#e6e6e6;--muted:#9aa4af;--line:#353b43;--soft:#2a2f36;--accent:#5b9bff;--warn:#fb923c;color-scheme:dark}}
.head{display:flex;align-items:center;gap:8px;padding:14px 16px 10px}
.title{font-size:16px;font-weight:600;color:inherit;text-decoration:none}
a.title:hover{color:var(--accent);text-decoration:underline;text-underline-offset:3px}
.ver{font-size:12px;color:var(--muted)}
.toast{margin-left:auto;font-size:12px;color:var(--ok);opacity:0;transition:opacity .2s}
.toast.on{opacity:1}
.x{border:0;background:transparent;color:var(--muted);font-size:20px;line-height:1;cursor:pointer;padding:0 2px}
.x:hover{color:var(--fg)}
.status{display:flex;align-items:center;gap:8px;margin:0 16px 10px;padding:7px 10px;border-radius:8px;background:var(--soft);font-size:12px;color:var(--muted)}
.dot{width:8px;height:8px;border-radius:50%;background:var(--ok);flex:none}
.status[data-state=down]{color:var(--bad)}.status[data-state=down] .dot{background:var(--bad)}
.status[data-state=auto] .dot{background:var(--warn)}
.status[data-state=off] .dot{background:var(--muted)}
.tabs{display:flex;margin:0 16px;border-bottom:1px solid var(--line)}
.tab{flex:1;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;background:transparent;color:var(--muted);padding:8px 0;cursor:pointer;font:inherit}
.tab:hover{color:var(--fg)}
.tab.on{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}
.body{overflow:auto;padding:12px 16px 4px;flex:1}
.page{display:none}.page.on{display:block}
.sec{margin:0 0 14px}
.sec-t{font-size:12px;font-weight:600;color:var(--muted);margin:0 0 4px}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:0}
.lbl{flex:1;min-width:0}
.sub{font-size:12px;color:var(--muted)}
select{font:inherit;font-size:13px;color:var(--fg);background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:4px 8px;max-width:200px;cursor:pointer}
.sw{appearance:none;-webkit-appearance:none;width:34px;height:20px;border-radius:10px;background:var(--line);position:relative;cursor:pointer;flex:none;margin:0;transition:background .15s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:left .15s}
.sw:checked{background:var(--accent)}.sw:checked::after{left:16px}
.seg{display:inline-flex;flex:none;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.seg button{border:0;background:transparent;color:var(--muted);font:inherit;font-size:12px;padding:3px 9px;cursor:pointer;white-space:nowrap}
.seg button+button{border-left:1px solid var(--line)}
.seg button.on{background:var(--accent);color:#fff}
.opt{border:1px solid var(--line);border-radius:10px;padding:0 10px;margin:0 0 8px}
.opt summary{cursor:pointer;font-size:12px;color:var(--muted);padding:0 0 6px}
.opt details .row{padding:5px 0}
.field{padding:6px 0}
.field>.lbl{font-size:12px;color:var(--muted);margin:0 0 4px}
.field select{max-width:none;min-width:150px}
.inp{box-sizing:border-box;width:100%;font:inherit;font-size:13px;color:var(--fg);background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:5px 8px;outline:none}
.inp:focus,select:focus{border-color:var(--accent);outline:none}
.line{display:flex;align-items:center;gap:8px}
.line>select{flex:1;min-width:0}
.sbtn{flex:none;font:inherit;font-size:12px;padding:4px 10px;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer;white-space:nowrap}
.sbtn:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
.sbtn:disabled{opacity:.5;cursor:default}
.ai .sub{margin-top:3px}
.ai-foot{padding:8px 0 2px}
.ai-st{flex:1;min-width:0;word-break:break-all}
.inp.code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5;resize:vertical;min-height:64px;white-space:pre;overflow:auto;tab-size:2}
.tpl{flex-wrap:wrap;gap:6px;margin-top:6px}
.tpl .sbtn{padding:2px 8px}
.tpl .sbtn.rec{border-color:var(--accent);color:var(--accent)}
.tpl .sbtn.rec::after{content:" · 推荐"}
.combo{position:relative;flex:1;min-width:0}
.ai-menu{display:none;position:absolute;left:0;right:0;top:calc(100% + 4px);z-index:3;max-height:232px;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.18);padding:4px}
.ai-menu.on{display:block}
.ai-menu .it{padding:5px 8px;border-radius:6px;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-menu .it.on{background:var(--soft);color:var(--accent)}
.ai-menu .it.cur::after{content:" ✓";color:var(--accent)}
.ai-menu .it b{color:var(--accent);font-weight:700}
.ai-menu .it.custom{color:var(--muted);border-top:1px dashed var(--line);border-radius:0 0 6px 6px}
.ai-menu .it.custom.on{color:var(--accent)}
.ai-menu .none{padding:6px 8px;font-size:12px;color:var(--muted)}
.tip{margin:0 0 8px}
.tree{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.tnode.l1+.tnode.l1{border-top:1px solid var(--line)}
.thead{display:flex;align-items:center;gap:8px;padding:8px 10px}
.thead.fold{cursor:pointer}
.thead.fold:hover{background:var(--soft)}
.caret{flex:none;width:0;height:0;border-left:5px solid var(--muted);border-top:4px solid transparent;border-bottom:4px solid transparent;margin:0 3px 0 2px;transition:transform .15s}
.caret.leaf{border-left-color:transparent}
.tnode.open>.thead>.caret{transform:rotate(90deg)}
.tkids{display:none;position:relative;padding:0 0 4px 16px}
.tnode.open>.tkids{display:block}
.tkids::before{content:"";position:absolute;left:15px;top:0;bottom:10px;border-left:1px solid var(--line)}
.l1>.thead>.lbl{font-weight:600}
.l2>.thead,.l3>.thead{padding:5px 10px}
.l3>.thead>.lbl{font-size:13px}
.cnt{font-size:12px;font-weight:400;color:var(--muted);margin-left:8px}
.badge{display:inline-block;font-size:11px;line-height:16px;padding:0 6px;border-radius:8px;background:var(--accent);color:#fff;margin-left:8px;font-weight:500;vertical-align:1px}
.tnode.dim>.thead>.lbl{opacity:.55}
.tnode.dim>.tkids{opacity:.5}
.sw.sm{width:28px;height:16px;border-radius:8px}.sw.sm::after{width:12px;height:12px}.sw.sm:checked::after{left:14px}
.sw:indeterminate{background:var(--accent);opacity:.55}.sw:indeterminate::after{left:9px}.sw.sm:indeterminate::after{left:8px}
@media (prefers-reduced-motion:reduce){.caret{transition:none}}
.hint{font-size:12px;color:var(--warn);padding:2px 0 6px}
.empty{color:var(--muted);font-size:13px;padding:18px 0;text-align:center}
.foot{display:flex;gap:8px;padding:10px 16px 14px;border-top:1px solid var(--line)}
.btn{flex:1;font:inherit;font-size:13px;padding:6px 0;border-radius:8px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.ball{z-index:9999;position:fixed;width:32px;height:32px;box-sizing:border-box;border-radius:50%;display:flex;align-items:center;justify-content:center;
 background:linear-gradient(135deg,#5b9bff,#2563eb);color:#fff;box-shadow:0 2px 8px rgba(37,99,235,.35),inset 0 0 0 1px rgba(255,255,255,.35);
 opacity:.6;transition:opacity .2s,transform .2s;cursor:pointer;user-select:none;touch-action:none;visibility:visible;
 font:600 14px/1 system-ui,sans-serif;white-space:nowrap;letter-spacing:normal;text-shadow:none;text-transform:none;direction:ltr;font-style:normal;text-indent:0}
.ball svg{width:18px;height:18px;display:block;pointer-events:none}
.ball::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:2px solid transparent;pointer-events:none}
.ball:hover{opacity:1;transform:scale(1.08)}
.ball[data-state=auto],.ball[data-state=down]{opacity:1}
.ball[data-state=off]{background:linear-gradient(135deg,#a1a1aa,#71717a);box-shadow:0 2px 6px rgba(0,0,0,.2)}
.ball[data-state=auto]::after{border-color:#f59e0b}
.ball[data-state=down]::after{border-color:#ef4444}
.ball[data-dock]{opacity:.28;filter:saturate(.35);box-shadow:none}
.ball[data-dock][data-state=auto],.ball[data-dock][data-state=down]{opacity:.75;filter:none}
.ball[data-dock=right]{transform:translateX(68%) scale(.85)}
.ball[data-dock=left]{transform:translateX(-68%) scale(.85)}
@media (pointer:coarse){.ball[data-dock=right]{transform:translateX(45%) scale(.85)}.ball[data-dock=left]{transform:translateX(-45%) scale(.85)}}
.ball[data-dock]:hover,.ball.dragging{transform:none;opacity:1;filter:none}
@media (prefers-color-scheme:dark){.ball{box-shadow:0 2px 10px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.15)}}
@media (prefers-reduced-motion:reduce){.ball{transition:none}.ball:hover{transform:none}}
`;

// 优先用可构造样式表(不受页面 CSP 的 style-src 限制), 不支持时退回 style 元素
function adoptCss(root, css) {
    try {
        if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function' && CSSStyleSheet.prototype.replaceSync) {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            // Firefox 沙箱里直接赋数组可能抛错, 先尝试 push
            try { root.adoptedStyleSheets.push(sheet); } catch (e) { root.adoptedStyleSheets = [sheet]; }
            return;
        }
    } catch (e) { /* 退回 style 元素 */ }
    const style = document.createElement('style');
    style.textContent = css;
    root.append(style);
}

