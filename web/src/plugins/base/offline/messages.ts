// 常駐とつながらないときの札の文言
import { defineMessages } from "../../../core/i18n/messages"

export const OFFLINE_MESSAGES = defineMessages({
  "Not connected to matomezu": { en: "Not connected to matomezu", ja: "matomezu とつながっていません" },
  "Your edits stay in this window and are sent when it connects. If you close this window, edits not sent yet are lost. Changes by AI do not arrive until it connects either. If it stays disconnected, start matomezu again.":
    {
      en: "Your edits stay in this window and are sent when it connects. If you close this window, edits not sent yet are lost. Changes by AI do not arrive until it connects either. If it stays disconnected, start matomezu again.",
      ja: "直した物はこの窓に残り、つながると送ります。この窓を閉じると、まだ送っていない物は消えます。AI の変更も、つながるまで届きません。つながらないままなら matomezu を起動し直してください。",
    },
  "Not connected to the other matomezu. It reads the latest contents again when it connects.": {
    en: "Not connected to the other matomezu. It reads the latest contents again when it connects.",
    ja: "相手の matomezu とつながっていません。つながると最新の中身を読み直します。",
  },
})
