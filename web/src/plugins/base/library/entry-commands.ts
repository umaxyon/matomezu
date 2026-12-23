// 書庫の画面のコマンド（エントリを作る・名前を変える・ロックする・写す・ゴミ箱に入れる・消す・動かす）: 中にブック・フォルダ・ページを作る、名前を変える、ロックを掛け外しする、写す、
// ゴミ箱に入れる・（ブックやバインダの中の物を）消す、ドラッグで落とした物を動かす。断られたらトーストで知らせる
// キーとキーの範囲は library/keys.ts

import { NO_PAGE } from "../../../core/book"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import { NO_STATE } from "../../../core/def/plugin-state"
import { placeOf } from "../../../core/entries"
import { NO_NAME, namingOf, rowTitle } from "../../../core/entry-titles"
import { type CommandActions, enabledHereOf, type ScreenCommandContext } from "../../../store/commands/def"
import { BOOK_CREATE } from "../book-new/book-create"
import { kit } from "../kit"
import { ENTRY_LOCK, ENTRY_UNLOCK } from "../lock"
import { duplicateRefusal } from "../pages/commands"
import { duplicatesPages } from "../pages/page-duplicate"
import { refusalToast } from "../utils/refusal"
import { LIBRARY_ADD_PAGE_MENU } from "./commands"
import {
  LIBRARY_NEW_BOOK_DIALOG,
  LIBRARY_NEW_FOLDER_DIALOG,
  LIBRARY_REMOVE_DIALOG,
  LIBRARY_RENAME_DIALOG,
} from "./dialog"
import type { Drop } from "./drop"
import { placedInBook, placedOutsideBooks, placedOutsideTrash } from "./entries"
import { ENTRY_DUPLICATE } from "./entry-duplicate"
import { ENTRY_MOVE, ENTRY_MOVE_OVER, ENTRY_RENAME, FOLDER_CREATE } from "./entry-move"
import { ENTRY_REMOVE } from "./entry-remove"
import { ENTRY_TRASH } from "./entry-trash"
import { PAGE_CREATE } from "./page-create"
import { LIBRARY_REFERENCE_REMOVE } from "./reference-actions"
import { bookOfReference } from "./reference-entries"
import { choosingIn, runShownRowCommand } from "./screen"
import {
  entryOf,
  findsNamed,
  type Handles,
  handled,
  handlesNamed,
  holder,
  type Named,
  openedIn,
  pageHolder,
  removes,
  renames,
  shownRowAt,
  trashes,
} from "./screen-reads"
import { libraryShownReadsOf } from "./shown-rows"
import { LIBRARY_PICKED } from "./state"

// 作る物を問うときの名前（名前は問いに渡らない。行う前は許可スコープから出した所で問い、run を呼ばない。作るブックは空のブックで問う。定義と機能台帳の「認可ステップ」）
const ASKED_TITLE = "-"

export const LIBRARY_BOOK_NEW = kit.defineScreenCommand({
  id: "library-book-new",
  readsSubjects: libraryShownReadsOf,
  title: "New book…",
  performs: [BOOK_CREATE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const into = holder(ctx, named)
    if (into !== undefined) a.openDialog(LIBRARY_NEW_BOOK_DIALOG.id, { into })
  },
  // 作る先に作ってよいかを、名前を決める前に問う（名前は問うためだけの物）
  performsWith: (ctx, named) => {
    const into = holder(ctx, named)
    return into === undefined ? [] : [{ action: BOOK_CREATE.id, args: { title: ASKED_TITLE, into } }]
  },
  // 参照エントリを置くために選んでいる間は出さない（作ったブックが選べる行になり、すぐ置いてしまうため）
  when: ctx => choosingIn(ctx) === undefined,
  accepts: findsNamed(holder),
})

export const LIBRARY_FOLDER_NEW = kit.defineScreenCommand({
  id: "library-folder-new",
  readsSubjects: libraryShownReadsOf,
  title: "New folder…",
  performs: [FOLDER_CREATE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const into = holder(ctx, named)
    if (into !== undefined) a.openDialog(LIBRARY_NEW_FOLDER_DIALOG.id, { into })
  },
  performsWith: (ctx, named) => {
    const into = holder(ctx, named)
    return into === undefined ? [] : [{ action: FOLDER_CREATE.id, args: { title: ASKED_TITLE, into } }]
  },
  when: () => true,
  accepts: findsNamed(holder),
})

// ページのタイプの一覧のメニューを、右クリックのメニューを開いた位置 pressed に開く（位置を受け取らなければ開かない。選んだタイプのページ作成ダイアログは、メニューの行が開く）
export const LIBRARY_PAGE_NEW = kit.defineScreenCommand({
  id: "library-page-new",
  readsSubjects: libraryShownReadsOf,
  title: "New page…",
  performs: [PAGE_CREATE.id], // メニューの行が開くダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const folder = pageHolder(ctx, named)
    if (folder !== undefined && named?.pressed) a.openContextMenu(LIBRARY_ADD_PAGE_MENU, { folder }, named.pressed)
  },
  // 作るページのタイプは、まだ決まっていない
  performsWith: (ctx, named) => {
    const folder = pageHolder(ctx, named)
    return folder === undefined ? [] : [{ action: PAGE_CREATE.id, args: { folder, type: ANY_PAGE_TYPE } }]
  },
  when: () => true,
  accepts: findsNamed(pageHolder),
})

export const LIBRARY_ENTRY_RENAME = kit.defineScreenCommand({
  id: "library-entry-rename",
  readsSubjects: libraryShownReadsOf,
  title: "Rename…",
  performs: [ENTRY_RENAME.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, renames, named)
    if (entry !== undefined) a.openDialog(LIBRARY_RENAME_DIALOG.id, { entry })
  },
  // 今の名前のままにするとして問う（名前の無い物は分からない）
  performsWith: (ctx, named) => {
    const entry = handled(ctx, renames, named)
    if (entry === undefined) return []
    const kind = placeOf(ctx.folders, entry)?.ref.kind
    const title =
      kind === undefined
        ? NO_NAME
        : kind === "page"
          ? ctx.pageTitle(entry)
          : (rowTitle(ctx.folders[entry], kind, namingOf(ctx.catalog, ctx.settings)) ?? NO_NAME)
    return title === NO_NAME ? "unknown" : [{ action: ENTRY_RENAME.id, args: { entry, title } }]
  },
  when: () => true,
  accepts: handlesNamed(renames),
})

// ロックを掛け外しするエントリ（ゴミ箱の外のブックかページ）の、今ロック中か（ブックとページのほかは undefined）
function lockedOf(ctx: ScreenCommandContext, entry: string): boolean | undefined {
  const kind = placedOutsideTrash(ctx.folders, entry)?.ref.kind
  if (kind === "book") {
    const book = ctx.folders[entry]
    return book?.folderRole === "book" ? book.locked === true : undefined
  }
  if (kind !== "page") return undefined
  const page = ctx.pageMeta(entry)
  return page === NO_PAGE ? undefined : page.locked === true
}

// ロックを掛ける（locked が false）か外す（true）エントリ: 扱うエントリのうち、今その状態のブックかページ
const lockSwitched = (ctx: ScreenCommandContext, named: Named | undefined, locked: boolean): string | undefined => {
  const entry = handled(ctx, () => true, named)
  return entry !== undefined && lockedOf(ctx, entry) === locked ? entry : undefined
}

// 書庫の行のロックを掛ける・外す（行の今の状態に合う方だけを出す）。断られたらトーストで知らせる
const lockCommand = (
  id: string,
  title: "Lock" | "Unlock",
  failed: "Could not lock" | "Could not unlock",
  action: typeof ENTRY_LOCK.id | typeof ENTRY_UNLOCK.id,
  locked: boolean,
) =>
  kit.defineScreenCommand({
    id,
    readsSubjects: libraryShownReadsOf,
    title,
    performs: [action],
    run: (ctx, a, named: Named | undefined) => {
      const entry = lockSwitched(ctx, named, locked)
      if (entry === undefined) return
      const done = a.perform(action, { entry })
      if (!done.ok) a.showToast(refusalToast(ctx.catalog, done, kit.message(failed)))
    },
    performsWith: (ctx, named) => {
      const entry = lockSwitched(ctx, named, locked)
      return entry === undefined ? [] : [{ action, args: { entry } }]
    },
    when: () => true,
    accepts: findsNamed((ctx, named) => lockSwitched(ctx, named, locked)),
  })

export const LIBRARY_ENTRY_LOCK = lockCommand("library-entry-lock", "Lock", "Could not lock", ENTRY_LOCK.id, false)
export const LIBRARY_ENTRY_UNLOCK = lockCommand(
  "library-entry-unlock",
  "Unlock",
  "Could not unlock",
  ENTRY_UNLOCK.id,
  true,
)

// 写す物: ブックかバインダの中か、書庫ホームかフォルダの直下に在るページ・バインダ・ブック（フォルダは写さない。読めない物のフォルダの中の物も写さない）
const duplicates: Handles = (folders, entry) => {
  const kind = placedOutsideBooks(folders, entry)?.ref.kind
  return placedInBook(folders, entry) || kind === "page" || kind === "binder" || kind === "book"
}

// 写すコマンドを出す物か: 写すエントリ（duplicates）で、ページ・バインダなら、そのタイプが複製を名乗る（duplicatesPages）とき。
// ブックは中のページを見ない（写せないページを持てば、押した時に断る）
export const typeDuplicates = (ctx: ScreenCommandContext, entry: string): boolean => {
  const binder = ctx.folders[entry]
  if (binder?.folderRole === "binder") return duplicatesPages(ctx.catalog, binder.pageType)
  const page = ctx.pageMeta(entry)
  return page === NO_PAGE || duplicatesPages(ctx.catalog, page.type)
}

// 写す: ページ・バインダ・ブックを、すぐ後ろに番号付きの名前で写す。断られたらトーストで知らせる。ページ・バインダは、そのタイプが複製を名乗るときだけ出す
export const LIBRARY_ENTRY_DUPLICATE = kit.defineScreenCommand({
  id: "library-entry-duplicate",
  readsSubjects: libraryShownReadsOf,
  title: "Duplicate",
  performs: [ENTRY_DUPLICATE.id],
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, duplicates, named)
    if (entry === undefined) return
    const done = a.perform(ENTRY_DUPLICATE.id, { entry })
    if (!done.ok) a.showToast({ kind: "warn", message: duplicateRefusal(ctx.catalog, done) })
  },
  performsWith: (ctx, named) => {
    const entry = handled(ctx, duplicates, named)
    return entry === undefined ? [] : [{ action: ENTRY_DUPLICATE.id, args: { entry } }]
  },
  when: () => true,
  accepts: findsNamed((ctx, named) => {
    const entry = handled(ctx, duplicates, named)
    return entry !== undefined && typeDuplicates(ctx, entry) ? entry : undefined
  }),
})

// エントリ entry をゴミ箱に入れる。断られたらトーストで知らせる。行えたら、それを選んでいれば外す
function trash(ctx: ScreenCommandContext, a: CommandActions, entry: string): void {
  const done = a.perform(ENTRY_TRASH.id, { entry })
  if (done.ok) a.updatePluginState(LIBRARY_PICKED, now => (now === entry ? NO_STATE : now))
  else a.showToast(refusalToast(ctx.catalog, done, kit.message("Could not move to trash")))
}

// ゴミ箱に入れる: 書庫ホームかフォルダの直下の物。Delete キーからは、ブックやバインダの中の物なら、消す前に確かめるダイアログを開く（同じ範囲の同じキーは 1 つのコマンドにしか結べない。
// 名指した物（メニューの行）は直下の物だけ受け付け、キーの表示もこの行に出す）
export const LIBRARY_ENTRY_TRASH = kit.defineScreenCommand({
  id: "library-entry-trash",
  readsSubjects: libraryShownReadsOf,
  title: "Move to trash",
  performs: [ENTRY_TRASH.id, ENTRY_REMOVE.id, LIBRARY_REFERENCE_REMOVE.id], // 中の物は、開いたダイアログが entry-remove を行う
  run: (ctx, a, named: Named | undefined) => {
    // 映す行は、名乗った消すコマンドに任せる（確かめはそのコマンドが出す）
    const row = shownRowAt(ctx, named)
    if (row) return row.def.remove === undefined ? undefined : runShownRowCommand(ctx, a, row.def.remove, row.id)
    // 参照エントリの行は、確かめずに消す（Delete キーは、このコマンドにだけ結ぶ）
    const ref = referenceAt(ctx, entryOf(ctx, named))
    if (ref) return removeReferenceIn(ctx, a, ref)
    const trashed = handled(ctx, trashes, named)
    if (trashed !== undefined) return trash(ctx, a, trashed)
    const entry = handled(ctx, removes, named)
    if (entry !== undefined) a.openDialog(LIBRARY_REMOVE_DIALOG.id, { entry })
  },
  performsWith: (ctx, named) => {
    const ref = referenceAt(ctx, entryOf(ctx, named))
    if (ref) return [{ action: LIBRARY_REFERENCE_REMOVE.id, args: ref }]
    const trashed = handled(ctx, trashes, named)
    if (trashed !== undefined) return [{ action: ENTRY_TRASH.id, args: { entry: trashed } }]
    const entry = handled(ctx, removes, named)
    return entry === undefined ? [] : [{ action: ENTRY_REMOVE.id, args: { entry } }]
  },
  when: () => true,
  // 参照エントリはいつも（確かめずに消す）。ほかは、名指した物は直下の物だけ。キーからは中の物も（消す前に確かめる）
  accepts: (ctx, named) => {
    // 映す行は、名乗った消すコマンドを今押せるときだけ（行う人が消せなければ Delete を受けない）
    const row = shownRowAt(ctx, named)
    if (row) return row.def.remove !== undefined && enabledHereOf(ctx)(row.def.remove, { record: row.id })
    return (
      referenceAt(ctx, entryOf(ctx, named)) !== undefined ||
      handled(ctx, trashes, named) !== undefined ||
      (!(named && ("entry" in named || "folder" in named)) && handled(ctx, removes, named) !== undefined)
    )
  },
})

// 参照エントリ id と、それを置いたブック（id が参照エントリでなければ undefined）
function referenceAt(
  ctx: ScreenCommandContext,
  id: string | undefined,
): { book: string; reference: string } | undefined {
  const book = id === undefined ? undefined : bookOfReference(ctx.folders, id)
  return book && id !== undefined ? { book: book.id, reference: id } : undefined
}

// 参照エントリ at を、確かめずに消す。断られたらトーストで知らせる。行えたら、それを選んでいれば外す
function removeReferenceIn(
  ctx: ScreenCommandContext,
  a: CommandActions,
  at: { book: string; reference: string },
): void {
  const done = a.perform(LIBRARY_REFERENCE_REMOVE.id, at)
  if (done.ok) a.updatePluginState(LIBRARY_PICKED, now => (now === at.reference ? NO_STATE : now))
  else a.showToast(refusalToast(ctx.catalog, done, kit.message("Could not delete")))
}

// 参照エントリの行の右クリックの「削除」: 確かめずに消す（指す先は変わらない）
export const LIBRARY_REFERENCE_DELETE = kit.defineScreenCommand({
  id: "library-reference-delete",
  readsSubjects: libraryShownReadsOf,
  title: "Delete",
  performs: [LIBRARY_REFERENCE_REMOVE.id],
  run: (ctx, a, { reference }: { reference: string }) => {
    const at = referenceAt(ctx, reference)
    if (at) removeReferenceIn(ctx, a, at)
  },
  performsWith: (ctx, named?: { reference: string }) => {
    const at = referenceAt(ctx, named?.reference)
    return at ? [{ action: LIBRARY_REFERENCE_REMOVE.id, args: at }] : []
  },
  when: () => true,
})

// 消す: ブックやバインダの中の物を、確かめるダイアログを開いてから消す（ダイアログが entry-remove を行う）
export const LIBRARY_ENTRY_REMOVE = kit.defineScreenCommand({
  id: "library-entry-remove",
  readsSubjects: libraryShownReadsOf,
  title: "Delete…",
  performs: [ENTRY_REMOVE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, removes, named)
    if (entry !== undefined) a.openDialog(LIBRARY_REMOVE_DIALOG.id, { entry })
  },
  performsWith: (ctx, named) => {
    const entry = handled(ctx, removes, named)
    return entry === undefined ? [] : [{ action: ENTRY_REMOVE.id, args: { entry } }]
  },
  when: () => true,
  accepts: handlesNamed(removes),
})

// 動かす（ドラッグで落としたとき）: エントリ entry を、落とす先 to（フォルダの index 番目か、ゴミ箱）へ。how は、先に同じ名前の物が在るときに利用者が選んだ手
// （"number" は番号を付ける。replaces は、消えると確かめた物を上書きする）。断られたらトーストで知らせる。選んでいた行が、開いているフォルダから出たら、選ぶのを外す
type Moving = { entry: string; to: Drop; how?: "number" | { replaces: string } }
export const LIBRARY_ENTRY_MOVE = kit.defineScreenCommand({
  id: "library-entry-move",
  readsSubjects: libraryShownReadsOf,
  title: "Move",
  performs: [ENTRY_MOVE.id, ENTRY_MOVE_OVER.id, ENTRY_TRASH.id],
  run: (ctx, a, { entry, to, how }: Moving) => {
    if (to.to === "trash") return trash(ctx, a, entry)
    const { into, index } = to
    const refused = (done: Parameters<typeof refusalToast>[1]) =>
      a.showToast(refusalToast(ctx.catalog, done, kit.message("Could not move")))
    const unpick = () => {
      if (into !== openedIn(ctx)) a.updatePluginState(LIBRARY_PICKED, now => (now === entry ? NO_STATE : now))
    }
    if (typeof how === "object") {
      // 消える物をほかの窓で直している最中かは常駐だけが知るので、答えを待って知らせる
      void a.performConfirmed(ENTRY_MOVE_OVER.id, { entry, into, index, replaces: how.replaces }).then(done => {
        if (done.ok) return unpick()
        if (done.reason !== "being-edited") return refused(done)
        a.showToast({
          kind: "warn",
          message: kit.message("Could not move"),
          detail: { message: kit.message("It is being edited") },
        })
      })
      return
    }
    const done = a.perform(ENTRY_MOVE.id, { entry, into, index, onConflict: how ?? "refuse" })
    if (!done.ok) return refused(done)
    unpick()
  },
  // 引数を受け取らずに問われたら（押す前のボタンなど）、分からない
  performsWith: (_ctx, moving?: Moving) => {
    if (!moving) return "unknown"
    const { entry, to, how } = moving
    if (to.to === "trash") return [{ action: ENTRY_TRASH.id, args: { entry } }]
    const { into, index } = to
    return typeof how === "object"
      ? [{ action: ENTRY_MOVE_OVER.id, args: { entry, into, index, replaces: how.replaces } }]
      : [{ action: ENTRY_MOVE.id, args: { entry, into, index, onConflict: how ?? "refuse" } }]
  },
  when: () => true,
})
