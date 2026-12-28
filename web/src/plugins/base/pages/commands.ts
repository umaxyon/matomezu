// ページ・バインダ・参照エントリのコマンドとダイアログ: ページを作る・開くコマンドと、ページ作成ダイアログ（作るものはダイアログで決める）。基本設定のダイアログと、それをページかブックのタブで開くコマンド。
// バインダと参照エントリを開く・変える・消すコマンドと、バインダの設定・削除のダイアログ。
// ページ作成ダイアログは、ページのタイプが自分のものにできる（dialogs.add。行うアクションは同じ page-add）

import { SHOWN_KINDS } from "../../../core/annotation"
import { findBinder, findPage, findReference, NO_BINDER, NO_PAGE } from "../../../core/book"
import type { MessageKey } from "../../../core/catalog"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import { binderOf, editingBackground, NOTHING_OPENED } from "../../../core/stage"
import { type CommandActions, type CommandContext, NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"
import type { DialogTaking, NewPageDialogArgs } from "../../../store/dialogs"
import { BOOK_UPDATE } from "../book-settings"
import { kit } from "../kit"
import { PAGE_CREATE } from "../library/page-create"
import { BOOK_LOCK, BOOK_UNLOCK, PAGE_LOCK, PAGE_UNLOCK } from "../lock"
import { entriesIn } from "../utils/entries-in"
import { siblingsOf } from "../utils/lineup"
import { NO_LINEUP } from "../utils/opened-lineup"
import { hasOpenedPage } from "../utils/opened-page"
import { whenPerformed } from "../utils/performed"
import { refusalMessage } from "../utils/refusal"
import { newPageShownOf } from "../utils/shown"
import { isAiWritten } from "./ai-written"
import { BINDER_DUPLICATE, BINDER_REMOVE, BINDER_UPDATE } from "./binders"
import { UNSEEN_REFERENCE } from "./book-duplicate"
import { lineupIn, showsPageDelete } from "./opened-lineup"
import { PAGE_ADD } from "./page-add"
import { duplicatesPages, PAGE_DUPLICATE, UNRENEWABLE_SHAPE } from "./page-duplicate"
import { PAGE_REMOVE } from "./page-remove"
import { PAGE_UPDATE } from "./page-update"
import { PAGES_UPDATE } from "./pages-update"
import { REFERENCE_REMOVE } from "./references"
import { pageStays } from "./stays"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // ページを複製できるか（無ければ複製できず、複製のコマンドも出さない）。宣言できるのは、ページの中の物の id を指すフィールドが、つなぐものの端と、タイプが足したフィールドの中の、id 1 つを文字列で持つ from・to と、survivesRenewedIds: false の形の中だけのタイプ（その形のあるページは、複製を断る）
    duplicatesPages?: boolean
  }
}

export type { NewPageDialogArgs }

export const NEW_PAGE_DIALOG = kit.defineDialogWith<NewPageDialogArgs>()({
  id: "page-new",
  title: "New page",
  content: newPageShownOf,
})

// ページを消す前に確かめるダイアログ（ページ一覧の右クリックのメニューから開く）
export const PAGE_DELETE_DIALOG = kit.defineDialogWith<{ page: string }>()({
  id: "page-delete",
  title: "Delete page",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
  edits: a => [a.page],
})

// バインダの設定のダイアログ（名前・紙・向き・削除）と、バインダを消す前に確かめるダイアログが受ける値: バインダの id
export interface BinderSettingsArgs {
  binder: string
}

export const BINDER_SETTINGS_DIALOG = kit.defineDialogWith<BinderSettingsArgs>()({
  id: "binder-settings",
  title: "Binder settings",
  content: a => ({ kind: SHOWN_KINDS.binder, id: a.binder }),
  edits: a => [a.binder],
})

export const BINDER_DELETE_DIALOG = kit.defineDialogWith<BinderSettingsArgs>()({
  id: "binder-delete",
  title: "Delete binder",
  content: a => ({ kind: SHOWN_KINDS.binder, id: a.binder }),
  edits: a => [a.binder],
})

// 基本設定のダイアログが受ける値: 選んで開くタブ（page はページ page の設定、book はステージのブックの設定）と、ページのタブで設定を変えるページ（開いたステージが開いている物の中のページ。
// 無ければページのタブを出さない）
export interface PageBookSettingsArgs {
  tab: "page" | "book"
  page?: string
}

// 基本設定のダイアログ: ページの設定とブックの設定のうち、どのタイプにも共通の物を、上のタブで切り替える（id はデータに残るので変えない）
export const PAGE_BOOK_SETTINGS_DIALOG = kit.defineDialogWith<PageBookSettingsArgs>()({
  id: "settings-dialog",
  title: "Basic settings",
  edits: a => (a.page === undefined ? [] : [a.page]),
  content: (a, ctx) => (a.page !== undefined ? { kind: SHOWN_KINDS.page, id: a.page } : ctx.stage),
})

// タイプの設定のダイアログが受ける値: 設定を変えるページ（開いたステージが開いている物の中のページ）
export interface TypeSettingsArgs {
  page: string
}

// タイプの設定のダイアログ: ページのタイプとアイテムのプラグインが定義したページの設定の項目と、タイプが足すコンポーネント（pageSettingsPanes）
export const TYPE_SETTINGS_DIALOG = kit.defineDialogWith<TypeSettingsArgs>()({
  id: "type-settings-dialog",
  title: "Type settings",
  edits: a => [a.page],
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})

// ページのタイプのプラグインが定義する「〇〇設定…」のコマンド（紙の右クリックのメニュー）の、id と題のほかの中身: 開いているページがタイプ type なら、
// そのページをタイプの設定のダイアログで開く。ほかのタイプのページでは出ない。ロック中も開ける（ダイアログが項目を押せなくする）
export function typeSettingsCommand(type: string) {
  const ofType = <C extends Pick<CommandContext, "page">>(ctx: C) => hasOpenedPage(ctx) && ctx.page.type === type
  return {
    performs: [PAGE_UPDATE.id],
    permissionScope: "opened-page",
    denied: "runs",
    run: (ctx: CommandContext, a: CommandActions) => {
      if (hasOpenedPage(ctx) && ctx.page.type === type) a.openDialog(TYPE_SETTINGS_DIALOG.id, { page: ctx.page.id })
    },
    when: ofType,
  } as const
}

// タイプ type のページ作成ダイアログ（タイプが名指していなければ base のダイアログ）。
// 受ける値が合うことは definePlugin が型で、名指したダイアログがあることは台帳アセンブルが確かめる
function newPageDialog(catalog: CoreCatalog, type: string): DialogTaking<NewPageDialogArgs>
function newPageDialog(catalog: CoreCatalog, type: string): string {
  return pageType(catalog, type).dialogs?.add ?? NEW_PAGE_DIALOG.id
}

// タイプ type のページ作成ダイアログを開く（binder を書けば、そのバインダに足す）。AI 書きのタイプは、利用者が作れないので出さない
export const PAGE_NEW = kit.defineCommand({
  id: "page-new",
  performs: [PAGE_ADD.id],
  permissionScope: { creates: "type" },
  title: "New page",
  run: (ctx, a, args: NewPageDialogArgs) => {
    if (ctx.book !== NO_BOOK && ctx.catalog.pageTypes.has(args.type))
      a.openDialog(newPageDialog(ctx.catalog, args.type), args)
  },
  when: ctx => ctx.book !== NO_BOOK,
  // 引数を undefined と分かって問われる所もあるので、引数が無ければ受け付ける
  accepts: (ctx, args) => !isAiWritten(ctx.catalog, (args as NewPageDialogArgs | undefined)?.type),
})

// タイプ type のページを、書庫のフォルダ folder（書庫ホーム・フォルダ・ブック・ブックの外のバインダ）に作るダイアログを開く。AI 書きのタイプは出さない
export const PAGE_NEW_IN_FOLDER = kit.defineScreenCommand({
  id: "page-new-in-folder",
  title: "New page",
  performs: [PAGE_CREATE.id], // 開いたダイアログが行う
  run: (ctx, a, args: { type: string; folder: string }) => {
    if (ctx.catalog.pageTypes.has(args.type)) a.openDialog(newPageDialog(ctx.catalog, args.type), args)
  },
  performsWith: (_ctx, args) => [{ action: PAGE_CREATE.id, args }],
  when: () => true,
  accepts: (ctx, args) => !isAiWritten(ctx.catalog, (args as { type: string } | undefined)?.type),
})

export const PAGE_OPEN = kit.defineCommand({
  id: "page-open",
  shownToVisitors: true,
  title: "Open page",
  run: (_ctx, a, page: string) => a.openPage(page),
  when: ctx => ctx.book !== NO_BOOK || ctx.outsideBinder !== NO_OUTSIDE_BINDER,
  enabled: ctx => !editingBackground(ctx.stage), // 背景編集モードの間は、ページを替えない（ページタブとページ一覧はこれを見て止まる）
})

// 開いているブックのバインダを開く（中の最初のページ。空ならバインダ）
export const BINDER_OPEN = kit.defineCommand({
  id: "binder-open",
  shownToVisitors: true,
  title: "Open binder",
  run: (_ctx, a, binder: string) => a.openBinder(binder),
  when: ctx => ctx.book !== NO_BOOK,
  enabled: ctx => !editingBackground(ctx.stage),
})

// 開いているブックの参照エントリ reference を開く（指す先がバインダなら、選んだページ chosen。無ければ最初のページ）
export const REFERENCE_OPEN = kit.defineCommand({
  id: "reference-open",
  shownToVisitors: true,
  title: "Open reference",
  run: (_ctx, a, { reference, chosen }: { reference: string; chosen?: string }) => a.openReference(reference, chosen),
  when: ctx => ctx.book !== NO_BOOK,
  enabled: ctx => !editingBackground(ctx.stage),
})

// 参照エントリ reference の指す先を、それが在る所で開く（ページならそのページ、バインダなら今見せているページか、最初のページ。開ける所に無ければ何もしない）
export const REFERENCE_SOURCE = kit.defineCommand({
  id: "reference-source",
  shownToVisitors: true,
  title: "Go to source",
  run: (ctx, a, { reference }: { reference: string }) => {
    const ref = ctx.book === NO_BOOK ? undefined : findReference(ctx.book, reference)
    if (!ref) return
    if (ref.of.kind === "page") return a.openPageById(ref.of.id)
    const binder = ctx.folders[ref.of.id]
    const ids = binder?.folderRole === "binder" ? entriesIn(ctx.folders, binder.id).map(p => p.id) : []
    const o = ctx.stage.opened
    const chosen = o !== NOTHING_OPENED && o.kind === "reference" && o.reference === reference ? o.chosen : NO_PAGE
    const page = ids.includes(chosen) ? chosen : ids[0]
    if (page) a.openPageById(page)
  },
  when: ctx => ctx.book !== NO_BOOK,
})

// 参照エントリ reference をブックの並びから消す（ゴミ箱には入れない。指す先は変わらない。Ctrl+Z で戻せる）
export const REFERENCE_DELETE = kit.defineCommand({
  id: "reference-delete",
  performs: [REFERENCE_REMOVE.id],
  permissionScope: "book",
  title: "Delete",
  run: (ctx, a, { reference }: { reference: string }) => {
    if (ctx.book !== NO_BOOK) a.perform(REFERENCE_REMOVE.id, { reference }, { book: ctx.book.id })
  },
  when: ctx => ctx.book !== NO_BOOK,
})

// 開いているページ（ブックの外のページでも）の設定を、基本設定のダイアログのページのタブで開く（ページの設定の項目が無いタイプでも、名前・紙・ロック・削除を持つ）
export const PAGE_SETTINGS = kit.defineCommand({
  id: "page-settings",
  performs: [PAGE_UPDATE.id, PAGE_LOCK.id, PAGE_UNLOCK.id],
  permissionScope: "opened-page",
  title: "Basic settings…",
  run: (ctx, a) => {
    if (hasOpenedPage(ctx)) a.openDialog(PAGE_BOOK_SETTINGS_DIALOG.id, { tab: "page", page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// ブックの設定を、基本設定のダイアログのブックのタブで開く（ページを開いていれば、ページのタブも出す）
export const BOOK_SETTINGS = kit.defineCommand({
  id: "book-settings",
  performs: [BOOK_UPDATE.id, PAGES_UPDATE.id, BOOK_LOCK.id, BOOK_UNLOCK.id],
  permissionScope: "book",
  title: "Book settings…",
  run: (ctx, a) =>
    a.openDialog(
      PAGE_BOOK_SETTINGS_DIALOG.id,
      hasOpenedPage(ctx) ? { tab: "book", page: ctx.page.id } : { tab: "book" },
    ),
  when: () => true,
})

// 紙の右クリックのメニューの「基本設定…」: 開いているページ（ブックの外のページでも）を、基本設定のダイアログのページのタブで開く（ブックに入っていれば、ブックのタブも出す）。
// ブックやページのロック中も開ける（ロックを外す鍵はダイアログにあり、ロック中の項目はダイアログが押せなくする）
export const PAGE_BOOK_SETTINGS = kit.defineCommand({
  id: "page-book-settings",
  performs: [PAGE_UPDATE.id, PAGE_LOCK.id, PAGE_UNLOCK.id],
  permissionScope: "opened-page",
  denied: "runs",
  title: "Basic settings…",
  run: (ctx, a) => {
    if (hasOpenedPage(ctx)) a.openDialog(PAGE_BOOK_SETTINGS_DIALOG.id, { tab: "page", page: ctx.page.id })
  },
  when: hasOpenedPage,
})

// ページ page（ページ一覧で右クリックしたページなど）の設定を、基本設定のダイアログのページのタブで開く
export const PAGE_SETTINGS_OF = kit.defineCommand({
  id: "page-settings-of",
  performs: [PAGE_UPDATE.id, PAGE_LOCK.id, PAGE_UNLOCK.id],
  permissionScope: { page: "page" },
  title: "Basic settings…",
  run: (ctx, a, { page }: { page: string }) => {
    const lineup = lineupIn(ctx)
    const found = lineup !== NO_LINEUP ? findPage(lineup, page) : NO_PAGE
    if (found !== NO_PAGE) a.openDialog(PAGE_BOOK_SETTINGS_DIALOG.id, { tab: "page", page })
  },
  when: ctx => lineupIn(ctx) !== NO_LINEUP,
})

// ページ page のすぐ後ろ（同じブックかバインダの中。ブックの外のバインダの中でも）に、同じタイプの新しいページを足して開く（ダイアログ無し。名前と紙はタイプの既定）
export const PAGE_ADD_AFTER = kit.defineCommand({
  id: "page-add-after",
  performs: [PAGE_ADD.id],
  // 作るのは、ページ page と同じタイプのページ
  permissionScope: (ctx, args: { page: string } | undefined) => {
    const lineup = lineupIn(ctx)
    const found = args && lineup !== NO_LINEUP ? findPage(lineup, args.page) : NO_PAGE
    return { creates: found !== NO_PAGE ? found.page.type : ANY_PAGE_TYPE }
  },
  title: "Add page here",
  run: (ctx, a, { page }: { page: string }) => {
    const book = lineupIn(ctx)
    if (book === NO_LINEUP) return
    const at = findPage(book, page)
    if (at === NO_PAGE) return
    const siblings = siblingsOf(book, page)
    const index = siblings.findIndex(e => e.id === page) + 1
    const done = a.perform(
      PAGE_ADD.id,
      { type: at.page.type, index, ...(at.binder !== NO_BINDER ? { into: { binder: at.binder.id } } : {}) },
      { book: book.id },
    )
    whenPerformed(done, made => a.openPage(made.page))
  },
  when: ctx => lineupIn(ctx) !== NO_LINEUP,
})

// 複製を断られたときに知らせる文（認可ステップが止めたなら、そのステップの名前）
export function duplicateRefusal(
  catalog: CoreCatalog,
  done: { reason: string; permission?: string; kind?: string },
): MessageKey {
  if (done.kind === UNRENEWABLE_SHAPE) return kit.message("Has a shape that cannot be copied")
  if (done.kind === UNSEEN_REFERENCE) return kit.message("Has a reference to something in the trash or unreadable")
  return refusalMessage(catalog, done, kit.message("Cannot be duplicated"))
}

// ページ page を複製して、できたページを開く（断られたらトーストで知らせる）。複製を名乗るタイプ（duplicatesPages）のページでだけ出す
export const PAGE_DUPLICATE_COMMAND = kit.defineCommand({
  id: "page-duplicate",
  performs: [PAGE_DUPLICATE.id],
  title: "Duplicate",
  run: (ctx, a, { page }: { page: string }) => {
    const lineup = lineupIn(ctx)
    if (lineup === NO_LINEUP) return
    const done = a.perform(PAGE_DUPLICATE.id, { page }, { book: lineup.id })
    if (done.ok) whenPerformed(done, made => a.openPage(made.page))
    else a.showToast({ kind: "warn", message: duplicateRefusal(ctx.catalog, done) })
  },
  // エントリとして複製する（ロックしたページも押せる。書庫の行の複製と同じ）
  permissionScope: { entry: "page" },
  when: ctx => lineupIn(ctx) !== NO_LINEUP,
  accepts: (ctx, args) => {
    const page = (args as { page: string } | undefined)?.page
    const lineup = lineupIn(ctx)
    const found = page === undefined || lineup === NO_LINEUP ? NO_PAGE : findPage(lineup, page)
    return found === NO_PAGE || duplicatesPages(ctx.catalog, found.page.type)
  },
})

// ページ page を消す前に確かめるダイアログを開く（ブックの外のバインダは空にならないので、その最後の 1 枚には出さない）
export const PAGE_DELETE = kit.defineCommand({
  id: "page-delete",
  performs: [PAGE_REMOVE.id],
  title: "Delete page…",
  run: (_ctx, a, { page }: { page: string }) => a.openDialog(PAGE_DELETE_DIALOG.id, { page }),
  permissionScope: { page: "page" },
  when: ctx => showsPageDelete(ctx.book, ctx.outsideBinder),
  accepts: (ctx, args) => {
    const lineup = lineupIn(ctx)
    const found = args && lineup !== NO_LINEUP ? findPage(lineup, args.page) : NO_PAGE
    return found !== NO_PAGE && !pageStays(ctx.catalog, found.page.type)
  },
})

// バインダ binder の設定のダイアログを開く
export const BINDER_SETTINGS = kit.defineCommand({
  id: "binder-settings",
  performs: [BINDER_UPDATE.id, BINDER_REMOVE.id],
  permissionScope: { entry: "binder" },
  title: "Settings…",
  run: (ctx, a, { binder }: BinderSettingsArgs) => {
    if (ctx.book !== NO_BOOK && findBinder(ctx.book, binder) !== NO_BINDER)
      a.openDialog(BINDER_SETTINGS_DIALOG.id, { binder })
  },
  when: ctx => ctx.book !== NO_BOOK,
})

// 文脈 ctx のステージで開いているバインダの id（ブックの中の、開いているページが入っているバインダか開いている空のバインダ。ブックの外のバインダを開いていれば、そのバインダ。無ければ null）
function openedBinderIn(ctx: CommandContext): string | null {
  if (ctx.book !== NO_BOOK) {
    const binder = binderOf(ctx.book, ctx.stage.opened)
    return binder === NO_BINDER ? null : binder
  }
  return ctx.outsideBinder !== NO_OUTSIDE_BINDER ? ctx.outsideBinder.id : null
}

// 開いているバインダ（開いているページが入っているバインダか、開いている空のバインダ。ブックの外のバインダを開いていれば、そのバインダ）の設定のダイアログを開く（フッタメニューの歯車。バインダの外のページを開いていれば出さない）
export const BINDER_SETTINGS_OPENED = kit.defineCommand({
  id: "binder-settings-opened",
  performs: [BINDER_UPDATE.id, BINDER_REMOVE.id],
  permissionScope: ctx => {
    const binder = openedBinderIn(ctx)
    return binder ? { entries: [binder] } : {}
  },
  title: "Settings",
  run: (ctx, a) => {
    const binder = openedBinderIn(ctx)
    if (binder) a.openDialog(BINDER_SETTINGS_DIALOG.id, { binder })
  },
  when: ctx => openedBinderIn(ctx) !== null,
})

// バインダ binder を中のページごと複製して、できたバインダを開く。複製を名乗るタイプ（duplicatesPages）のバインダでだけ出す
export const BINDER_DUPLICATE_COMMAND = kit.defineCommand({
  id: "binder-duplicate",
  performs: [BINDER_DUPLICATE.id],
  permissionScope: { entry: "binder" },
  title: "Duplicate",
  run: (ctx, a, { binder }: BinderSettingsArgs) => {
    if (ctx.book === NO_BOOK) return
    const done = a.perform(BINDER_DUPLICATE.id, { binder }, { book: ctx.book.id })
    if (done.ok) whenPerformed(done, made => a.openBinder(made.binder))
    else a.showToast({ kind: "warn", message: duplicateRefusal(ctx.catalog, done) })
  },
  when: ctx => ctx.book !== NO_BOOK,
  accepts: (ctx, args) => {
    const binder = (args as BinderSettingsArgs | undefined)?.binder
    const found = binder === undefined || ctx.book === NO_BOOK ? NO_BINDER : findBinder(ctx.book, binder)
    return found === NO_BINDER || duplicatesPages(ctx.catalog, found.pageType)
  },
})

// バインダ binder を消す前に確かめるダイアログを開く
export const BINDER_DELETE = kit.defineCommand({
  id: "binder-delete",
  performs: [BINDER_REMOVE.id],
  permissionScope: { entry: "binder" },
  title: "Delete…",
  run: (_ctx, a, { binder }: BinderSettingsArgs) => a.openDialog(BINDER_DELETE_DIALOG.id, { binder }),
  when: ctx => ctx.book !== NO_BOOK,
})
