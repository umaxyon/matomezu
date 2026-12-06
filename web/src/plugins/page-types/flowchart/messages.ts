// フローチャートのプラグインの文言（ページのタイプの名前、流れの向きの設定、分岐から出る線のキャプションの候補、自動で整列とその確認のダイアログ）
import { defineMessages } from "../../../plugin-api"

export const FLOWCHART_MESSAGES = defineMessages({
  Flowchart: { en: "Flowchart", ja: "フローチャート" },
  "Flow direction": { en: "Flow direction", ja: "流れの向き" },
  Down: { en: "Down", ja: "下へ" },
  Right: { en: "Right", ja: "右へ" },
  Yes: { en: "Yes", ja: "Yes" },
  Branch: { en: "Branch", ja: "分岐" },
  "To show steps whose path splits on a condition": {
    en: "To show steps whose path splits on a condition",
    ja: "条件で道が分かれる手順を見せるとき",
  },
  "Receive the request": { en: "Receive the request", ja: "申請を受ける" },
  "100,000 yen or more?": { en: "100,000 yen or more?", ja: "10 万円以上？" },
  "The section manager approves": { en: "The section manager approves", ja: "課長が承認する" },
  "The department manager approves": { en: "The department manager approves", ja: "部長が承認する" },
  Pay: { en: "Pay", ja: "支払う" },
  No: { en: "No", ja: "No" },
  "Auto align": { en: "Auto align", ja: "自動で整列" },
  "Auto align…": { en: "Auto align…", ja: "自動で整列…" },
  "Does not fit on the paper": { en: "Does not fit on the paper", ja: "紙に収まりません" },
  "Arrange the layout automatically?": {
    en: "Arrange the layout automatically?",
    ja: "レイアウトを自動で整えてもよいですか？",
  },
  "Fit {shapes} to the page and align": {
    en: "Fit {shapes} to the page and align",
    ja: "{shapes}をページに合わせて整列",
  },
  "List separator": { en: ", ", ja: "・" },
  Run: { en: "Run", ja: "実行" },
  Cancel: { en: "Cancel", ja: "キャンセル" },
})
