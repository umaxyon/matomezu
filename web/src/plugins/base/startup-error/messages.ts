// 起動エラーの画面の文言。見出しは止めた理由の種類によらず 1 つ、説明・ボタン・直せなかったときの 1 行目・補足（直す手の無い窓の物も）は種類（StartupErrorKind）ごと
import { defineMessages } from "../../../core/i18n/messages"

export const STARTUP_ERROR_MESSAGES = defineMessages({
  "Cannot open matomezu": { en: "Cannot open matomezu", ja: "matomezu を開けません" },
  "Some added plugins could not be added": {
    en: "Some added plugins could not be added",
    ja: "組み込めない追加プラグインがあります",
  },
  "Disable and open": { en: "Disable and open", ja: "無効にして開く" },
  "Could not disable": { en: "Could not disable", ja: "無効にできませんでした" },
  "Cannot reach the matomezu server": { en: "Cannot reach the matomezu server", ja: "常駐につながりません" },
  "Pages of disabled plugins move to the unreadable folder, and come back when the plugins are enabled again": {
    en: "Pages of disabled plugins move to the unreadable folder, and come back when the plugins are enabled again",
    ja: "無効にしたプラグインのページは読めない物のフォルダへ移り、有効にし直すと元の所へ戻ります",
  },
  "Opening matomezu on the user's screen turns these plugins off. Then reload this window": {
    en: "Opening matomezu on the user's screen turns these plugins off. Then reload this window",
    ja: "利用者の画面で matomezu を開くと、これらのプラグインは無効になります。そのあと、この窓を読み直してください",
  },
})
