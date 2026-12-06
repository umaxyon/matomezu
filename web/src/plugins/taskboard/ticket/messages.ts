// ticket の文言
import { defineMessages } from "../../../plugin-api"

export const TICKET_MESSAGES = defineMessages({
  ticket: { en: "Ticket", ja: "チケット" },
  closedProject: { en: "Closed project", ja: "閉じたプロジェクト" },
  "add ticket": { en: "Add a ticket", ja: "チケットを足す" },
  "update ticket": { en: "Change a ticket", ja: "チケットを直す" },
  "remove ticket": { en: "Remove a ticket", ja: "チケットを消す" },
  "lock ticket": { en: "Lock a ticket", ja: "チケットをロックする" },
  "unlock ticket": { en: "Unlock a ticket", ja: "チケットのロックを外す" },
  // 優先度とチケットボリュームの段の名前（カード・チケットスクリーン・横断検索で使う）
  "priority lowest": { en: "lowest", ja: "最小" },
  "priority low": { en: "low", ja: "小" },
  "priority medium": { en: "medium", ja: "中" },
  "priority high": { en: "high", ja: "大" },
  "priority highest": { en: "highest", ja: "最大" },
  "volume none": { en: "none", ja: "未" },
  "volume xs": { en: "XS", ja: "XS" },
  "volume s": { en: "S", ja: "S" },
  "volume m": { en: "M", ja: "M" },
  "volume l": { en: "L", ja: "L" },
  "volume xl": { en: "XL", ja: "XL" },
  // ワンタッチ操作（伝言のスタンド）。管理者経由のボタンの文言は、そのまま管理者への伝言の文になる
  "Please assign this ticket": { en: "Please assign this ticket", ja: "振ってください" },
  "Please take the assignees off this ticket": {
    en: "Please take the assignees off this ticket",
    ja: "担当を外してください",
  },
  "Please move this ticket to another lane": {
    en: "Please move this ticket to another lane",
    ja: "レーンを移してください",
  },
  "Please close this ticket": { en: "Please close this ticket", ja: "閉じてください" },
  "Move to lane": { en: "Move to lane", ja: "レーンを移す" },
  Assign: { en: "Assign", ja: "担当にする" },
  Assignee: { en: "assignee", ja: "担当" },
  Unassign: { en: "Unassign", ja: "担当から外す" },
  "Lane to move the ticket to": { en: "Lane to move the ticket to", ja: "移すレーン" },
  "Keep the lane": { en: "Keep the lane", ja: "このまま" },
  "A completed ticket takes no assignees": {
    en: "A completed ticket takes no assignees",
    ja: "完了したチケットには担当を付けられません",
  },
})
