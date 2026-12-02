# HTML Report Editor

直接在 AI 生成的 HTML 報告上改字、刪段落，存回一份乾淨的 HTML，圖表和流程圖照常運作。

https://github.com/user-attachments/assets/deb9dcc0-f40a-492d-92ca-3efbf0680685

> 🔊 示範影片含旁白，請開啟聲音。影片檔也收在 [demo/html-report-editor-demo.mp4](demo/html-report-editor-demo.mp4)。

## 使用

1. 用 Chrome 或 Edge 開啟 `editor.html`（雙擊即可，不需要安裝）。
2. 把報告拖進視窗，或按「開啟檔案」。
3. 開始修改：

| 操作 | 方式 |
|---|---|
| 選取 | 點一下 |
| 改字 | 雙擊，或點已選取的元素；Enter 完成、Shift+Enter 換行、Esc 取消 |
| 刪除 | 選取後按 Delete，或用工具列的「刪除」 |
| 選到上一層 | ↑（例如從儲存格選到整列） |
| 復原／重做 | ⌘Z ／ ⌘⇧Z |
| 儲存 | ⌘S 直接寫回原檔；「另存新檔」另存一份 |
| 操作報告本身的按鈕／分頁 | 按住 Option（Alt）再點 |

## 開發

```bash
npm install
npx playwright install chromium
npm run build     # src/* → editor.html
npm test          # Playwright 端對端測試
```

開發時可以啟動 `node scripts/serve.mjs`，然後開啟 `http://localhost:4173/src/index.html`，直接以 ES module 執行原始碼。

架構與路線圖請見 [docs/architecture.md](docs/architecture.md)。
