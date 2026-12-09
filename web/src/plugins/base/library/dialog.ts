// 書庫の画面から出すダイアログ
import { SHOWN_KINDS } from "../../../core/annotation"
import { kit } from "../kit"
import { libraryShownOf } from "../utils/shown"

// フォルダ into（書庫ホームかフォルダ）にブックを作るダイアログ
export const LIBRARY_NEW_BOOK_DIALOG = kit.defineDialogWith<{ into: string }>()({
  id: "library-book-new",
  title: "New book",
  content: a => ({ kind: SHOWN_KINDS.folder, id: a.into }),
})
// フォルダ into（書庫ホームかフォルダ）にフォルダを作るダイアログ
export const LIBRARY_NEW_FOLDER_DIALOG = kit.defineDialogWith<{ into: string }>()({
  id: "library-folder-new",
  title: "New folder",
  content: a => ({ kind: SHOWN_KINDS.folder, id: a.into }),
})
// エントリ entry の名前を変えるダイアログ
export const LIBRARY_RENAME_DIALOG = kit.defineDialogWith<{ entry: string }>()({
  id: "library-entry-rename",
  title: "Rename",
  content: (a, ctx) => libraryShownOf(ctx.folders, a.entry),
})
// ブックやバインダの中のエントリ entry を消す前に確かめるダイアログ
export const LIBRARY_REMOVE_DIALOG = kit.defineDialogWith<{ entry: string }>()({
  id: "library-entry-remove",
  title: "Delete",
  content: (a, ctx) => libraryShownOf(ctx.folders, a.entry),
})
