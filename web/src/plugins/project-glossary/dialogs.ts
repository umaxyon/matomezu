// 用語集のダイアログ: 用語の行を書く（term が無ければ足す）・使わない言葉の一覧をまとめて直す。page は用語集のページ
import { SHOWN_KINDS } from "../../plugin-api"
import { kit } from "./kit"
import { TERM_PROPOSAL } from "./proposal"

export interface TermDialogArgs {
  page: string
  category?: string
  term?: string
}
export interface RenameDialogArgs {
  page: string
  category: string
  ids: string[]
}
export const RENAME_DIALOG = kit.defineDialogWith<RenameDialogArgs>()({
  id: "rename-category",
  title: "Rename category",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
export interface BannedDialogArgs {
  // 省略は一覧、null は追加、id は 1 語の編集
  word?: string | null
  page: string
}

// 提案 proposal（プロジェクト project の物）の確認待ちの語を全部採用するかを確かめる
export interface AdoptAllDialogArgs {
  project: string
  proposal: string
}

export const ADOPT_ALL_DIALOG = kit.defineDialogWith<AdoptAllDialogArgs>()({
  id: "adopt-all",
  title: "Adopt all terms",
  content: a => ({ kind: TERM_PROPOSAL.id, id: a.proposal }),
})
export const TERM_DIALOG = kit.defineDialogWith<TermDialogArgs>()({
  id: "term",
  title: "Term",
  content: a =>
    a.term !== undefined
      ? { kind: SHOWN_KINDS.item, id: a.term, page: a.page }
      : { kind: SHOWN_KINDS.page, id: a.page },
})
export const BANNED_DIALOG = kit.defineDialogWith<BannedDialogArgs>()({
  id: "banned",
  title: "Edit words not to use",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
