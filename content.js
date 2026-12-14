// 学习通粘贴解锁 v1.4
// 关键改动：把捕获逻辑直接挂到“同源 iframe 所在的 window”上（UEditor 编辑器就在这种 iframe 里），
// 这样即使扩展的 manifest 注入没覆盖到该 frame，也能拦下粘贴。
// 同时把每次诊断写到下载目录 cx-paste-report.json，并存入扩展 storage 作为兜底。

(function () {
  'use strict';
  const VERSION = '1.4.2';
  const BLOCK_ATTRS = ['onpaste', 'oncopy', 'oncut', 'ondragstart', 'ondrop', 'oncontextmenu'];
  const EDITABLE_SEL =
    'textarea,input[type="text"],input:not([type]),[contenteditable="true"],[contenteditable=""]';
  const BADGE_ID = 'cx-paste-badge';
  const attached = new WeakSet();

  const viewOf = (doc) => doc.defaultView || window;

  function isVisible(el) {
    try {
      if (!el || !el.getClientRects().length) return false;
      const s = el.ownerDocument.defaultView.getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity || '1') > 0.05;
    } catch (e) { return false; }
  }
  function desc(el) {
    if (!el || !el.tagName) return '?';
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return c ? s + '.' + c : s;
  }
  function isField(el) {
    const w = el.ownerDocument && el.ownerDocument.defaultView;
    return !!w && (el instanceof w.HTMLTextAreaElement || el instanceof w.HTMLInputElement);
  }

  /* ---------- 徽标 ---------- */
  const badgeTimers = new WeakMap();
  function badge(doc, text, bg) {
    try {
      const root = doc.documentElement;
      if (!root) return;
      let el = doc.getElementById(BADGE_ID);
      if (!el) {
        el = doc.createElement('div');
        el.id = BADGE_ID;
        // 放左下角：学习通的「暂时保存 / 提交」固定在右上角，徽标压上去会挡按钮
        el.style.cssText =
          'position:fixed;bottom:10px;left:10px;z-index:2147483647;font:12px/1.6 ' +
          '"Microsoft YaHei",-apple-system,"Segoe UI",sans-serif;padding:4px 9px;border-radius:5px;' +
          'color:#fff;opacity:.92;pointer-events:auto;cursor:pointer;user-select:none;' +
          'box-shadow:0 2px 10px rgba(0,0,0,.35);' +
          'white-space:nowrap;max-width:45vw;overflow:hidden;text-overflow:ellipsis';
        el.title = '点击可导出诊断文件（仅在排查问题时需要）';
        el.addEventListener('click', function () { exportDiag(doc); });
        root.appendChild(el);
      }
      el.textContent = text;
      el.style.background = bg || '#1f6f3f';
      el.style.display = 'block';
      clearTimeout(badgeTimers.get(doc));
      badgeTimers.set(doc, setTimeout(function () { el.style.display = 'none'; }, 10000));
    } catch (e) { /* ignore */ }
  }

  /* ---------- 清理内联拦截属性 ---------- */
  function clearAttrs(el) {
    if (!el || !el.getAttribute) return;
    for (const a of BLOCK_ATTRS) if (el.hasAttribute(a)) el.removeAttribute(a);
  }
  function strip(doc) {
    try {
      if (doc.documentElement) clearAttrs(doc.documentElement);
      doc.querySelectorAll('*').forEach(clearAttrs);
    } catch (e) { /* ignore */ }
  }

  /* ---------- 写入 ---------- */
  function insertRange(doc, host, text) {
    try {
      const sel = doc.getSelection && doc.getSelection();
      if (!sel || !sel.rangeCount) return false;
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const n = doc.createTextNode(text);
      r.insertNode(n);
      r.setStartAfter(n);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      return true;
    } catch (e) { return false; }
  }

  function insertEditable(doc, host, text) {
    try { host.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    let ok = false;
    try { ok = doc.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok) ok = insertRange(doc, host, text);
    try { host.dispatchEvent(new (viewOf(doc).Event)('input', { bubbles: true })); } catch (e) { /* ignore */ }
    return ok;
  }

  function insertField(el, text) {
    const w = el.ownerDocument.defaultView;
    const proto = el instanceof w.HTMLTextAreaElement ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
    const d = Object.getOwnPropertyDescriptor(proto, 'value');
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
    const next = el.value.slice(0, start) + text + el.value.slice(end);
    if (d && d.set) d.set.call(el, next); else el.value = next;
    const pos = start + text.length;
    try { el.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    try { el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
    el.dispatchEvent(new w.Event('change', { bubbles: true }));
    return el.value.indexOf(text) !== -1;
  }

  function insertText(doc, text) {
    let ae = doc.activeElement;
    if (ae && ae.tagName === 'IFRAME') {
      try {
        const inner = ae.contentDocument;
        if (inner && inner.documentElement) return insertText(inner, text);
      } catch (e) { /* 跨域 */ }
    }
    let el = null;
    if (ae && ae !== doc.body && ae !== doc.documentElement && (isField(ae) || ae.isContentEditable) && isVisible(ae)) {
      el = ae;
    } else {
      const vis = Array.prototype.slice.call(doc.querySelectorAll(EDITABLE_SEL)).filter(isVisible);
      if (vis.length) el = vis[vis.length - 1];
    }
    if (!el) return { ok: false, why: '未找到可见输入框（' + (doc === document ? '主页面' : 'iframe') + '）' };
    try {
      if (el.isContentEditable) {
        const ok = insertEditable(doc, el, text);
        return { ok: ok, why: '编辑器 ' + desc(el) + (ok ? ' 写入成功' : ' 写入未生效') };
      }
      const ok = insertField(el, text);
      return { ok: ok, why: desc(el) + (ok ? ' 写入成功' : ' 写入失败') };
    } catch (e) {
      return { ok: false, why: '写入异常 ' + desc(el) + ': ' + (e && e.message) };
    }
  }

  function stillPresent(doc, text) {
    const head = text.slice(0, 8);
    const list = Array.prototype.slice.call(doc.querySelectorAll(EDITABLE_SEL));
    for (const el of list) {
      const v = el.value != null ? el.value : (el.innerText || el.textContent || '');
      if (v.indexOf(head) !== -1) return true;
    }
    try { return (doc.body.innerText || '').indexOf(head) !== -1; } catch (e) { return false; }
  }

  /* ---------- 诊断 ---------- */
  function collect(doc, kind, result) {
    try {
      const cands = Array.prototype.slice.call(doc.querySelectorAll(EDITABLE_SEL)).map(function (el) {
        const r = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(), id: el.id,
          cls: String(el.className || '').slice(0, 60),
          visible: isVisible(el), w: r.width | 0, h: r.height | 0,
          ce: !!el.isContentEditable,
          placeholder: (el.placeholder || el.getAttribute('data-placeholder') || '').slice(0, 40)
        };
      });
      const frames = Array.prototype.slice.call(doc.querySelectorAll('iframe')).map(function (f) {
        let same = false, editable = false;
        try {
          const d = f.contentDocument;
          same = !!d;
          editable = !!(d && d.body && (d.body.isContentEditable || d.designMode === 'on'));
        } catch (e) { /* cross-origin */ }
        const r = f.getBoundingClientRect();
        return {
          id: f.id, cls: String(f.className || '').slice(0, 40),
          src: (f.getAttribute('src') || '').slice(0, 100),
          w: r.width | 0, h: r.height | 0, sameOrigin: same, editable: editable
        };
      });
      const toasts = Array.prototype.slice
        .call(doc.querySelectorAll('[class*="tip"],[class*="toast"],[class*="message"],[class*="notice"],[role="alert"]'))
        .filter(isVisible).slice(0, 8)
        .map(function (el) { return { cls: String(el.className || '').slice(0, 50), text: (el.innerText || '').slice(0, 80) }; });
      const ae = doc.activeElement;
      return {
        version: VERSION, kind: kind, time: new Date().toISOString(),
        docIsTop: doc === document, href: doc.location ? doc.location.href.slice(0, 300) : '',
        activeElement: ae ? { tag: ae.tagName.toLowerCase(), id: ae.id, ce: !!ae.isContentEditable } : null,
        candidates: cands, frames: frames, toasts: toasts, result: result || null
      };
    } catch (e) {
      return { version: VERSION, kind: kind, error: String(e) };
    }
  }

  const lastDiag = new WeakMap();

  // saveFile 为 true 时才落盘成文件；平时只在本机扩展 storage 里留最近一份，避免下载目录被刷屏。
  function report(doc, kind, result, saveFile) {
    const data = collect(doc, kind, result);
    lastDiag.set(doc, data);
    try {
      if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return;
      chrome.runtime.sendMessage({ type: 'cx-report', data: data, saveFile: !!saveFile });
    } catch (e) { /* ignore */ }
  }

  // 点击徽标：把刚才那次粘贴的诊断导出成文件（排查用）
  function exportDiag(doc) {
    const data = lastDiag.get(doc) || collect(doc, 'manual', null);
    try {
      if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return;
      chrome.runtime.sendMessage({ type: 'cx-report', data: data, saveFile: true });
      badge(doc, '已导出 cx-paste-report.json', '#1a5a9a');
    } catch (e) { /* ignore */ }
  }

  /* ---------- 事件处理 ---------- */
  function onPaste(e, doc) {
    try { e.stopImmediatePropagation(); } catch (err) { /* ignore */ }
    let text = '';
    try { text = e.clipboardData ? e.clipboardData.getData('text/plain') : ''; } catch (err) { /* ignore */ }
    if (!text) { badge(doc, '剪贴板为空', '#8a5a00'); report(doc, 'paste-empty', null, false); return; }
    try { e.preventDefault(); } catch (err) { /* ignore */ }
    badge(doc, '捕获粘贴 ' + text.length + ' 字…', '#1a5a9a');
    setTimeout(function () {
      const r = insertText(doc, text);
      badge(doc, (r.ok ? '✓ ' : '✗ ') + r.why + ' v' + VERSION, r.ok ? '#1f6f3f' : '#a01b1b');
      report(doc, 'paste', r, !r.ok);
      setTimeout(function () {
        if (!stillPresent(doc, text)) {
          badge(doc, '✗ 写入后被页面清空 v' + VERSION, '#a01b1b');
          report(doc, 'cleared', { ok: false, why: '内容被页面异步清空' }, true);
        }
      }, 400);
    }, 0);
  }

  function guardPaste(doc) {
    const w = viewOf(doc);
    w.addEventListener('paste', function (e) { onPaste(e, doc); }, true);
    w.addEventListener('beforeinput', function (e) {
      const t = e.inputType || '';
      if (t === 'insertFromPaste' || t === 'insertFromPasteAsQuotation') {
        try { e.stopImmediatePropagation(); } catch (err) { /* ignore */ }
      }
    }, true);
    ['copy', 'cut', 'dragstart', 'drop'].forEach(function (type) {
      w.addEventListener(type, function (e) {
        try { e.stopImmediatePropagation(); } catch (err) { /* ignore */ }
      }, true);
    });
    w.addEventListener('keydown', function (e) {
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'v' || k === 'x' || k === 'c')) {
        try { e.stopImmediatePropagation(); } catch (err) { /* ignore */ }
      }
    }, true);
  }

  function attach(doc) {
    if (!doc || attached.has(doc) || !doc.documentElement) return;
    attached.add(doc);
    strip(doc);
    try {
      const M = viewOf(doc).MutationObserver;
      new M(function (ms) {
        for (const m of ms) {
          for (const n of m.addedNodes) if (n.nodeType === 1) { clearAttrs(n); n.querySelectorAll && n.querySelectorAll('*').forEach(clearAttrs); }
          if (m.type === 'attributes') clearAttrs(m.target);
        }
      }).observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: BLOCK_ATTRS });
    } catch (e) { /* ignore */ }
    guardPaste(doc);
    scanFrames(doc);
  }

  function scanFrames(doc) {
    let frames = [];
    try { frames = Array.prototype.slice.call(doc.querySelectorAll('iframe')); } catch (e) { return; }
    for (const f of frames) {
      try {
        const d = f.contentDocument;
        if (d && d.documentElement) attach(d);
      } catch (e) { /* 跨域 */ }
    }
  }

  /* ---------- 启动 ---------- */
  attach(document);
  function boot() {
    attach(document);
    badge(document, '粘贴解锁 v' + VERSION + ' 已激活', '#1f6f3f');
    if (window.top === window) report(document, 'boot', null, false);
    scanFrames(document);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
  setInterval(function () { scanFrames(document); }, 1200);
})();
