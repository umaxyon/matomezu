// 実行ログの文言
import { defineMessages } from "../../../core/i18n/messages"

export const DEVELOPER_LOG_MESSAGES = defineMessages({
  "Execution log": { en: "Execution log", ja: "実行ログ" },
  "Adds a screen to the control center that shows the calls of AIs and the warnings. For people who make plugins. Only calls made after you turn it on are kept.":
    {
      en: "Adds a screen to the control center that shows the calls of AIs and the warnings. For people who make plugins. Only calls made after you turn it on are kept.",
      ja: "AI の呼び出しと warning を見る画面を、コントロールセンターに出す。プラグインを作る人向け。オンにしてからの呼び出しだけが残る。",
    },
  "AI calls": { en: "AI calls", ja: "AI の呼び出し" },
  "warning {count}": { en: "warning {count}", ja: "warning {count}" },
  "Plugin of the log": { en: "Plugin", ja: "プラグイン" },
  "All plugins": { en: "All", ja: "すべて" },
  "Failures only": { en: "Failures only", ja: "失敗だけ" },
  "Clear the log": { en: "Clear", ja: "消す" },
  "Time of the call": { en: "Time", ja: "時刻" },
  "Called action": { en: "Action", ja: "アクション" },
  "Outcome of the call": { en: "Outcome", ja: "結末" },
  "Reason of the refusal": { en: "Reason", ja: "理由" },
  "Call succeeded": { en: "Success", ja: "成功" },
  "Call refused": { en: "Refused", ja: "断り" },
  "Call failed": { en: "Failed", ja: "失敗" },
  "Explanation of the call": { en: "Explanation", ja: "説明" },
  "Target of the call": { en: "Target", ja: "対象" },
  "Record of the call": { en: "Record", ja: "レコード" },
  "Arguments of the call": { en: "Arguments", ja: "引数" },
  "Cut because it is long": { en: "Cut because it is long", ja: "長いので途中まで" },
  "Number of the warning": { en: "Number", ja: "番号" },
  "Text of the warning": { en: "Text", ja: "内容" },
  "No calls": { en: "No calls", ja: "呼び出しはありません" },
  "No warnings": { en: "No warnings", ja: "warning はありません" },
  "Could not read the execution log": { en: "Could not read the execution log", ja: "実行ログを読めませんでした" },
})
