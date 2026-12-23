// プロジェクトの文言。初期テンプレ（レーン・チケットタグとそれぞれのプロンプト）は、プロジェクトを作るときの言語で写す
import { defineMessages } from "../../../plugin-api"

export const PROJECT_MESSAGES = defineMessages({
  project: { en: "Project", ja: "プロジェクト" },
  "add project": { en: "Add a project", ja: "プロジェクトを足す" },
  "update project": { en: "Change a project", ja: "プロジェクトを直す" },
  "close project": { en: "Close a project", ja: "プロジェクトを閉じる" },
  "reopen project": { en: "Reopen a project", ja: "プロジェクトを開け直す" },
  "delete project": { en: "Delete a project", ja: "プロジェクトを削除する" },
  "Project {name}": { en: "Project {name}", ja: "プロジェクト {name}" },
  "Lane “{name}”": { en: "Lane “{name}”", ja: "レーン「{name}」" },
  "Tag “{name}”": { en: "Tag “{name}”", ja: "タグ「{name}」" },
  "Tickets in the lane “{name}” become unsorted": {
    en: "Tickets in the lane “{name}” become unsorted",
    ja: "レーン「{name}」のチケットは、未分類になる",
  },
  "The current work of workrooms may be chosen again": {
    en: "The current work of workrooms may be chosen again",
    ja: "ワークルームのカレントワークが、選び直されることがある",
  },
  "Tag color": { en: "Color", ja: "色" },
  "Tag in use": { en: "In use", ja: "使う" },
  "Done lane": { en: "Done lane", ja: "完了レーン" },
  "Working lane": { en: "Working lane", ja: "作業中レーン" },
  Unsorted: { en: "Unsorted", ja: "未分類" },
  "Request lane": { en: "Lane", ja: "レーン" },
  "Request story": { en: "Story", ja: "ストーリー" },
  "Request tags": { en: "Tags", ja: "タグ" },
  "template lane todo": { en: "To do", ja: "未着手" },
  "template lane todo prompt": {
    en: "When told to add a task, add the ticket here and set a fitting tag",
    ja: "タスク追加、と言われたらここにチケットを追加し、適切なタグを設定する",
  },
  "template lane doing": { en: "Doing", ja: "作業中" },
  "template lane doing prompt": {
    en: "When a ticket is assigned to you, move it to this lane",
    ja: "チケットを割り当てられたら、このレーンにチケットを移動する",
  },
  "template lane done": { en: "Done", ja: "完了" },
  "template lane done prompt": {
    en: "Follow the project's workflow for review and delivery. When no work remains, use the specified procedure to close the ticket.",
    ja: "プロジェクトのワークフローに従って確認と取り込みを済ませ、残作業がなくなったら、指定の方法でチケットを閉じる",
  },
  "template tag task": { en: "Task", ja: "タスク" },
  "template tag task prompt": {
    en: "A normal task. Use this tag when none is given",
    ja: "通常のタスク。指定が無い場合はこのタグをつける",
  },
  "template tag bug": { en: "Bug", ja: "バグ" },
  "template tag bug prompt": {
    en: "Use this tag when filing a fault of an existing feature",
    ja: "既存機能の不具合を起票する場合に付ける",
  },
})
