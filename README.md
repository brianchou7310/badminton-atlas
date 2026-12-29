# 羽技圖鑑

寫實 3D 球員示範 41 招羽球技巧，從發球、高遠球、殺球到魚躍救球。每招都有分解動作、要點、常見錯誤和練習方法，擊球瞬間有超慢動作特寫。

線上版：https://brianchou7310.github.io/badminton-atlas/

## 本機執行

純靜態網站，不需要 build。ES modules 要透過 HTTP 載入，不能直接點開 `index.html`：

```bash
npx serve .
```

## 目錄

| 路徑 | 內容 |
| --- | --- |
| `js/data.js` | 41 招的文字：要點、錯誤、練習、分解動作 |
| `js/moves.js` | 每招的站位、來球、出球與鏡頭 |
| `js/anims.js` | 每招的動作關鍵影格 |
| `js/rig.js`、`js/swing.js` | 骨架、IK、關節限制、揮拍節奏 |
| `js/impact.js`、`js/shuttle.js` | 擊球物理、拍桿彎曲、羽球翻正與飛行 |
| `js/stage.js`、`js/figure.js` | three.js 場景、球員與球拍 |
| `js/flights.js` | 由 `tools/solve.mjs` 產生，不要手動改 |
| `tools/armsolve.mjs` | 依人體活動範圍求解手肘、前臂與手腕角度 |
| `model/` | 球員模型與貼圖 |
| `media/` | 技巧卡片用的影片、封面與分解圖 |

## 修改招式

改過 `moves.js`、`anims.js`、`rig.js`、`swing.js` 或 `impact.js` 之後，要重算球路和手臂角度：

```bash
npm run solve
```

`media/` 的影片是事先錄好的，不會跟著更新。

## 說明

- 動作依教學資料設計，不是真人動作捕捉，也沒有教練審過。
- 手腕與前臂的角度限制在人體活動範圍內，指節會貼合拍柄；正手、反手各有一種握法。
- 球速、拍速等數字是物理模型的估算，用文獻中的跳殺實測數據校準。
- 第三方授權列在 `vendor/LICENSES.txt`，包含 three.js、Libraries.dev 元件與 Microsoft Rocketbox 球員模型。
