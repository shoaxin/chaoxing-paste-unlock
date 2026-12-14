// 学习通粘贴解锁 — service worker（v1.4）
// 作用：把内容脚本发来的诊断信息落盘，方便排查“粘贴没反应”发生在哪一层。
// 两条通路：1) data: URL 下载到下载目录；2) chrome.storage.local 兜底（可离线读取扩展 LevelDB）。
// 注意：不要用 blob: URL —— service worker 创建的 blob 交给下载器常常静默失败。

const FILE = 'cx-paste-report.json';

function toDataUrl(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return 'data:application/json;charset=utf-8;base64,' + btoa(bin);
}

async function save(data) {
  const text = JSON.stringify(data, null, 2);
  try {
    await chrome.storage.local.set({ lastReport: text, lastReportTime: Date.now() });
  } catch (e) {
    console.warn('[cx] storage 失败', e);
  }
  try {
    await chrome.downloads.download({
      url: toDataUrl(text),
      filename: FILE,
      conflictAction: 'overwrite',
      saveAs: false
    });
    return { downloaded: true };
  } catch (e) {
    console.warn('[cx] 下载失败', e);
    return { downloaded: false, error: String(e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'cx-report') return;
  save(msg.data).then((r) => {
    try { sendResponse(r); } catch (e) { /* ignore */ }
  });
  return true;
});
