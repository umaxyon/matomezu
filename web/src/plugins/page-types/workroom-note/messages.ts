// ワークルームのノートのプラグインの文言（ページのタイプと 2 枚の名前、ビュー、行を書くダイアログ、設定、認可ステップ）
import { defineMessages } from "../../../plugin-api"

export const WORKROOM_NOTE_MESSAGES = defineMessages({
  "Workroom notebooks": { en: "Workroom notebooks", ja: "ワークルームのノート" },
  "Notes each workroom keeps across sessions: what is going on, and how to work here": {
    en: "Notes each workroom keeps across sessions: what is going on, and how to work here",
    ja: "ワークルームがセッションをまたいで持つノート（今の状況と、ここでの進め方）",
  },
  "Workroom note page": { en: "Workroom note", ja: "ワークルームのノート" },
  "Workroom note": { en: "Workroom note", ja: "ワークルームノート" },
  "Operations note": { en: "Operations note", ja: "運用ノート" },
  "Administrator's note": { en: "Administrator's note", ja: "管理者ノート" },
  "Workroom note line": { en: "Line of a workroom note or operations note", ja: "ノートの行" },
  "Workroom note lines": { en: "Lines of the workroom's notes", ja: "ノートの行" },
  "Workroom note writers": { en: "Workroom note writers", ja: "ワークルームのノートを書ける者" },
  "Project administrator's note": { en: "Project administrator's note", ja: "プロジェクトの管理者ノート" },
  characters: { en: "characters", ja: "字" },
  "The most characters an AI can write in its workroom note": {
    en: "The most characters an AI can write in its workroom note",
    ja: "AI がワークルームノートに書ける字数の上限",
  },
  "The most characters an AI can write in its operations note": {
    en: "The most characters an AI can write in its operations note",
    ja: "AI が運用ノートに書ける字数の上限",
  },
  "The most characters the administrator's AI can write in the administrator's note": {
    en: "The most characters the administrator's AI can write in the administrator's note",
    ja: "管理者の AI が管理者ノートに書ける字数の上限",
  },
  "The most characters a project administrator's AI can write in its note": {
    en: "The most characters a project administrator's AI can write in its note",
    ja: "プロジェクトの管理者の AI が書ける字数の上限",
  },
  "{count} / {limit} characters": { en: "{count} / {limit} characters", ja: "{count} / {limit} 字" },
  Today: { en: "Today", ja: "今日" },
  "{days} days ago": { en: "{days} days ago", ja: "{days} 日前" },
  "1 day ago": { en: "1 day ago", ja: "1 日前" },
  "No lines yet": { en: "No lines yet", ja: "まだ行がありません" },
  "Add a line": { en: "Add a line", ja: "行を足す" },
  "Edit line": { en: "Edit line", ja: "行を直す" },
  "Remove line": { en: "Remove line", ja: "行を消す" },
  Text: { en: "Text", ja: "文" },
  Note: { en: "Note", ja: "置き場" },
  "Over the limit of the {note} ({limit} characters) by {over}": {
    en: "Over the limit of the {note} ({limit} characters) by {over}",
    ja: "{note}の上限 {limit} 字を {over} 字超えます",
  },
  Cancel: { en: "Cancel", ja: "キャンセル" },
  Save: { en: "Save", ja: "保存" },
  "Could not write the line": { en: "Could not write the line", ja: "行を書けませんでした" },
  "add workroom note line": { en: "Add a line to a workroom note or operations note", ja: "ノートの行を足す" },
  "update workroom note line": { en: "Update a line of a workroom note or operations note", ja: "ノートの行を直す" },
  "remove workroom note line": { en: "Remove a line of a workroom note or operations note", ja: "ノートの行を消す" },
})
