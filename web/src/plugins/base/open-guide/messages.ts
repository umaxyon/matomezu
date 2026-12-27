// 常駐が知らないブラウザに出す、開き方の案内の文言
import { defineMessages } from "../../../core/i18n/messages"

export const OPEN_GUIDE_MESSAGES = defineMessages({
  "How to open matomezu": { en: "How to open matomezu", ja: "matomezu の開き方" },
  "How to open matomezu beside the chat": {
    en: "How to open matomezu beside the chat",
    ja: "matomezu を横で開くには",
  },
  "Ask the AI like this": { en: "Ask the AI like this", ja: "AI に、次のように頼んでください" },
  "“{words}”": { en: "“{words}”", ja: "「{words}」" },
  "open matomezu beside the chat": { en: "open matomezu beside the chat", ja: "matomezu を横で開いて" },
  "Too many windows are open": { en: "Too many windows are open", ja: "開いている窓が多すぎます" },
  "Close another window in this browser, and matomezu opens here": {
    en: "Close another window in this browser, and matomezu opens here",
    ja: "このブラウザのほかの窓を閉じると、ここに開きます",
  },
  "Ask your AI to “run {command}”, or run it in a terminal": {
    en: "Ask your AI to “run {command}”, or run it in a terminal",
    ja: "AI に「{command} を実行して」と頼むか、ターミナルで実行してください",
  },
  "Type the code shown on the screen of the machine running matomezu (Settings › Network › Open on another machine)": {
    en: "Type the code shown on the screen of the machine running matomezu (Settings › Network › Open on another machine)",
    ja: "matomezu を動かしているマシンの画面（設定 › ネットワーク › ほかのマシンで開く）に出たコードを入れてください",
  },
  Code: { en: "Code", ja: "コード" },
  Open: { en: "Open", ja: "開く" },
  "The code is wrong or has expired": { en: "The code is wrong or has expired", ja: "コードが違うか、切れています" },
  "Could not reach matomezu": { en: "Could not reach matomezu", ja: "matomezu につながりません" },
})
