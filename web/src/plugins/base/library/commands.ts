// 書庫の画面のコマンド（履歴とメニューの名前）: 書庫の履歴を元に戻す・やり直す（library-revert で、最後の画面の履歴の段が変えた所を置き直す）。
// 置き直しても何も変わらない書庫の履歴の段は、動かして飛ばし、その次の書庫の履歴の段を置き直す。断られたらトーストで知らせる。その間のほかの変更とぶつかって断られた（土台かアクションが断った）なら、
// 2 行目にそう出し、その画面の履歴の段を捨てる（次はその前の画面の履歴の段を置き直す）。認可ステップが止めた（ロック中など）なら、その画面の履歴の段は動かさない。
// 書庫の画面の右クリックのメニューの名前。ほかのコマンドは open-commands・entry-commands・tree-arrows（ツリーの行へ移る所は tree-goto）
// キーとキーの範囲は library/keys.ts

import { LIBRARY_HISTORY } from "../../../core/history"
import { type CommandActions, type ScreenCommandContext, tryPerformOf } from "../../../store/commands/def"
import { restoreSteps } from "../history"
import { kit } from "../kit"
import { LIBRARY_REVERT, libraryRevertArgs } from "./revert"
import { libraryShownReadsOf } from "./shown-rows"

// 最後の書庫の履歴の段を、from の向きに置き直す（ステージエントリの画面の履歴の restore と同じ決まり。plugins/base/history/index.ts）
function restore(ctx: ScreenCommandContext, a: CommandActions, from: "undo" | "redo"): void {
  const to = from === "undo" ? "before" : "after"
  const steps = [...ctx.libraryHistory[from]].reverse()
  restoreSteps(ctx, a, LIBRARY_HISTORY, from, steps, {
    perform: step => ({ done: a.perform(LIBRARY_REVERT.id, libraryRevertArgs(step, to)) }),
    tries: s => tryPerformOf(a)(LIBRARY_REVERT.id, libraryRevertArgs(s, to)),
  })
}

export const LIBRARY_UNDO = kit.defineScreenCommand({
  id: "library-undo",
  readsSubjects: libraryShownReadsOf,
  title: "Undo in the library",
  performs: [LIBRARY_REVERT.id],
  whileSent: "waits",
  run: (ctx, a) => restore(ctx, a, "undo"),
  when: () => true,
  enabled: ctx => ctx.libraryHistory.undo.length > 0,
})

export const LIBRARY_REDO = kit.defineScreenCommand({
  id: "library-redo",
  readsSubjects: libraryShownReadsOf,
  title: "Redo in the library",
  performs: [LIBRARY_REVERT.id],
  whileSent: "waits",
  run: (ctx, a) => restore(ctx, a, "redo"),
  when: () => true,
  enabled: ctx => ctx.libraryHistory.redo.length > 0,
})

// 書庫の画面の右クリックのメニュー: 行（ツリーの行・中身の一覧のアイコン）のメニューと、中身の一覧の何も無い所のメニュー（受け取るのは、開いているフォルダ）
export const LIBRARY_ENTRY_CONTEXT = kit.name("library-entry-context")
export const LIBRARY_FOLDER_CONTEXT = kit.name("library-folder-context")
// 書庫の画面の、ブックの中身に並ぶ参照エントリの行のメニュー（受け取るのは、参照エントリの id。エントリのコマンドが参照エントリの id を受けないよう、行のメニューとは分ける）
export const LIBRARY_REFERENCE_CONTEXT = kit.name("library-reference-context")
// 「ページ新規作成」を押して開く、ページのタイプの一覧のメニュー（受け取るのは、作る先のフォルダ。行はメニューが自分で出す）
export const LIBRARY_ADD_PAGE_MENU = kit.name("library-add-page-menu")
// LibraryView が開くメニュー（LibraryView を描くウィジェットが、contextMenus に書く）
export const LIBRARY_CONTEXT_MENUS = [
  LIBRARY_ENTRY_CONTEXT,
  LIBRARY_FOLDER_CONTEXT,
  LIBRARY_REFERENCE_CONTEXT,
  LIBRARY_ADD_PAGE_MENU,
] as const
