// フローチャートのプラグインの文言（ページのタイプの名前、流れの向きの設定、分岐から出る線のキャプションの候補、自動で整列とその確認のダイアログ）
import { defineMessages } from "../../../plugin-api"

export const FLOWCHART_MESSAGES = defineMessages({
  Loop: { en: "Loop", ja: "繰り返し" },
  "To show steps that repeat until a condition is met": {
    en: "To show steps that repeat until a condition is met",
    ja: "条件を満たすまで同じ手順を回すとき",
  },
  "Write the draft": { en: "Write the draft", ja: "下書きを書く" },
  "Check it": { en: "Check it", ja: "見直す" },
  "Until there are no mistakes": { en: "Until there are no mistakes", ja: "間違いが無くなるまで" },
  "Fix the mistakes found": { en: "Fix the mistakes found", ja: "見つけた間違いを直す" },
  "Send it": { en: "Send it", ja: "送る" },
  Flowchart: { en: "Flowchart", ja: "フローチャート" },
  "Flow direction": { en: "Flow direction", ja: "流れの向き" },
  Down: { en: "Down", ja: "下へ" },
  Right: { en: "Right", ja: "右へ" },
  Yes: { en: "Yes", ja: "はい" },
  Branch: { en: "Branch", ja: "分岐" },
  "To show steps whose path splits on a condition": {
    en: "To show steps whose path splits on a condition",
    ja: "条件で道が分かれる手順を見せるとき",
  },
  Start: { en: "Start", ja: "始め" },
  End: { en: "End", ja: "終わり" },
  "Receive the request": { en: "Receive the request", ja: "申請を受け取る" },
  "100,000 yen or more?": { en: "100,000 yen or more?", ja: "10 万円以上？" },
  "The section manager approves": { en: "The section manager approves", ja: "課長が承認する" },
  "The department manager approves": { en: "The department manager approves", ja: "部長が承認する" },
  Pay: { en: "Pay", ja: "支払う" },
  No: { en: "No", ja: "いいえ" },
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
  "Flowchart settings…": { en: "Flowchart settings…", ja: "フローチャート設定…" },
})
