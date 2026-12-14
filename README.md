# 学习通粘贴解锁 · Chaoxing Paste Unlock

一个轻量的浏览器扩展（Manifest V3），用于解除**学习通（超星）作业/考试页面**的粘贴限制：按 `Ctrl+V` 后由扩展接管写入，文字能正常出现在编辑器里。

> 仅用于个人学习、资料整理等正当场景；请遵守所在学校与平台的考试纪律。作者不对违规使用负责。

## 特性

- 拦截页面在 `paste / beforeinput / keydown / copy / cut` 上的阻止逻辑（含内联 `onpaste` 等属性，持续清理）
- 不依赖浏览器把脚本注入 iframe：主页面脚本会**直接给同源 iframe 挂载捕获监听**，因此 UEditor 这类富文本编辑器也能写入
- 按目标文档的原型链做原生写入（`HTMLTextAreaElement.prototype` 的 value setter、`execCommand('insertText')`、Range 兜底），并派发 `input/change`，兼容 Vue/React 受控输入框
- 写入后 350ms 复查，能识别"写进去又被页面异步清空"的情况
- 右上角状态徽标，出问题时能看到具体原因
- **只在出错时**才把诊断写成 `cx-paste-report.json`（下载目录），平时不写文件；也可点徽标手动导出

## 安装（开发者模式）

1. 下载或克隆本仓库
2. Edge 打开 `edge://extensions`（Chrome 为 `chrome://extensions`）
3. 打开「开发人员模式」
4. 点「加载解压缩的扩展」，选择本仓库根目录（含 `manifest.json` 的那一层）
5. 打开学习通作业页并**刷新一次**，右上角出现 `粘贴解锁 v1.4.1 已激活` 即生效

## 使用

- 在答案框中直接 `Ctrl+V`，徽标会显示写入结果
- 若显示 `✗ 未找到可见输入框`、`✗ 写入后被页面清空`，请看下方排查
- 徽标在**左下角**，10 秒后自动淡出；点它可以把当前诊断导出成文件

## 截图

商店用整窗截图（1280×800，标签页、网址、题干与答案正文已打码）：

![作业页](docs/screenshots/store-1280x800.png)

局部细节：

| 徽标提示 | 页面右上角的保存/提交按钮 |
| --- | --- |
| ![已激活](docs/screenshots/badge-activated.png) | ![工具栏](docs/screenshots/page-toolbar.png) |

> 页面是真实截图，个人信息与作业内容做了马赛克。整窗图里左下角的徽标是按扩展实际样式（`content.js` 的 `badge()`）单独渲染后叠加的——截图时它已经过了 10 秒自动隐藏，叠加位置与真实渲染位置一致（`bottom:10px; left:10px`），素材见 `assets/badge-v1.4.2.png`。

## 排查

**写入失败**时会自动把诊断写到下载目录的 `cx-paste-report.json`；任何情况下都可以**点击右上角徽标**手动导出。诊断里包含：

| 字段 | 含义 |
| --- | --- |
| `candidates` | 页面上所有文本框/富文本（是否可见、尺寸、占位符） |
| `frames` | iframe 的 id / src / 尺寸 / 是否同源 / 是否可编辑 |
| `activeElement` | 粘贴瞬间焦点所在元素 |
| `result` | 本次写入是否成功及原因 |

把该文件（可脱敏后）贴到 issue 里，能大幅加快定位。最近一次诊断同时存在 `chrome.storage.local` 的 `lastReport` 键里。

## 工作原理

`content.js` 在 `document_start` 注入所有匹配的 frame，然后：

1. 在 `window` 上用捕获阶段监听 `paste`，第一时间 `stopImmediatePropagation()`，使页面自己的拦截器收不到事件
2. 从 `clipboardData` 取纯文本，自行写入当前焦点元素（或同源可编辑 iframe、页面上最后一个可见编辑器）
3. 顺带清理 DOM 上残留的 `onpaste/onbeforeinput/oncopy/...` 内联属性，并用 `MutationObserver` 处理后插入的节点

`sw.js` 只负责把诊断信息落盘（`data:` URL 下载 + `chrome.storage.local`），不联网、不上传。

## 隐私

- 不收集、不上传任何数据；无远程请求
- 权限仅 `downloads`（写诊断文件）与 `storage`（本地存最近一份诊断）
- 诊断文件只在写入失败或你主动点徽标导出时才会产生，且只写在你自己机器的下载目录

## 兼容性

- Edge / Chrome 等 Chromium 内核浏览器，Manifest V3
- 已在 Edge 上验证通过

## 目录结构

```
manifest.json       扩展清单（MV3）
content.js          核心：捕获粘贴并原生写入
sw.js               service worker：落盘/存储诊断
icons/              图标 16/32/48/128/256（商店用 256）
tools/make_icons.py 图标生成脚本（Pillow）
```

## 开发

改完代码后在 `edge://extensions` 点扩展卡片上的「重新加载」，再刷新目标页面即可生效。

重新生成图标（需要 Pillow）：

```powershell
python tools/make_icons.py
```

上架商店用的安装包：

```powershell
Compress-Archive -Path manifest.json,content.js,sw.js,icons -DestinationPath chaoxing-paste-unlock.zip -Force
```

## License

[MIT](LICENSE)
