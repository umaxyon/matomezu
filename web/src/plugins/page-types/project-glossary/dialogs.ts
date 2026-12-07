// 用語集のダイアログ: 用語の行を書く（term が無ければ足す）・使わない言葉を書く（banned が無ければ足す）。page は用語集のページ
import { kit } from "./kit"

export interface TermDialogArgs {
  page: string
  term?: string
}
export interface BannedDialogArgs {
  page: string
  banned?: string
}

export const TERM_DIALOG = kit.defineDialogWith<TermDialogArgs>()({ id: "term" })
export const BANNED_DIALOG = kit.defineDialogWith<BannedDialogArgs>()({ id: "banned" })
