// 閉じたプロジェクトの一覧の文言
import { defineMessages } from "../../../plugin-api"

export const CLOSED_PROJECTS_MESSAGES = defineMessages({
  "Closed projects": { en: "Closed projects", ja: "閉じたプロジェクト" },
  "Closed projects ({count})": { en: "Closed projects ({count})", ja: "閉じたプロジェクト（{count}）" },
  "No project is closed": { en: "No project is closed", ja: "閉じたプロジェクトはありません" },
  "{count} tickets": { en: "{count} tickets", ja: "チケット {count} 件" },
  Delete: { en: "Delete", ja: "削除" },
  "Delete the project {name}?": { en: "Delete the project {name}?", ja: "プロジェクト「{name}」を削除しますか？" },
  "Its tickets, stories and ticket histories are deleted too": {
    en: "Its tickets, stories and ticket histories are deleted too",
    ja: "チケット・ストーリー・チケット履歴も一緒に消えます",
  },
  "Delete the project": { en: "Delete the project", ja: "削除する" },
  "Do not delete": { en: "Do not delete", ja: "削除しない" },
  "Could not delete the project": { en: "Could not delete the project", ja: "削除できませんでした" },
  Close: { en: "Close", ja: "閉じる" },
})
