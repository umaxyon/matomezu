// 用語集のダイアログ: 用語の行を書く（term が無ければ足す）・使わない言葉の一覧をまとめて直す。page は用語集のページ
import { kit } from "./kit"

export interface TermDialogArgs {
  page: string
  term?: string
}
export interface BannedDialogArgs {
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
})
export const TERM_DIALOG = kit.defineDialogWith<TermDialogArgs>()({ id: "term", title: "Term" })
export const BANNED_DIALOG = kit.defineDialogWith<BannedDialogArgs>()({ id: "banned", title: "Edit words not to use" })
