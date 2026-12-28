import { NO_STATE } from "../../../core/def/plugin-state"
import { type CommandActions, type CommandContext, NO_BOOK, NO_PAGE } from "../../../store/commands/def"
import { kit } from "../kit"
import { hasOpenedPage, openedPagesOf } from "../utils/opened-page"
import {
  hitsIn,
  ownerOfPiece,
  replaceable,
  replaceOneStep,
  type SearchFrom,
  searchableOf,
  spotFrom,
  stepHit,
} from "./search"
import { NEW_SEARCH, SEARCH_PICK_STATE, SEARCH_STATE, type SearchOpen, searchHere, searchOf } from "./state"
import { TEXT_REPLACE } from "./text-replace"

// 開いているページの id（ページを開いていなければ NO_PAGE）
const hereId = (ctx: CommandContext): string => (hasOpenedPage(ctx) ? ctx.page.id : NO_PAGE)
// 開いているページが探せるか
const searchable = (ctx: CommandContext) =>
  searchableOf(ctx.catalog, hasOpenedPage(ctx) ? ctx.page : undefined) !== "none"
// 探せるページの全部: 開いている物のページの全部
const within = openedPagesOf
// 覚えた検索の範囲（検索していなければ NO_STATE）
function searchScopeOf(ctx: CommandContext): SearchOpen["scope"] | typeof NO_STATE {
  const search = searchOf(ctx)
  return search === NO_STATE ? NO_STATE : search.scope
}
// 検索ダイアログを開いているか
const opened = (ctx: CommandContext) => searchable(ctx) && searchOf(ctx) !== NO_STATE

// 範囲 scope・焦点 focus で検索ダイアログを開く（開いていれば、探す字と切り替えはそのままで範囲と焦点だけ変える。閉じると探す字も消える）
const open = (scope: SearchOpen["scope"] | "keep", focus: SearchOpen["focus"]) => ({
  run: (ctx: CommandContext, a: CommandActions) =>
    a.updatePluginState(SEARCH_STATE, was => {
      const kept = searchHere(was, ctx.book !== NO_BOOK)
      const base = kept === NO_STATE ? { ...NEW_SEARCH, scope: "page" as const, focus, opened: 0 } : kept
      return {
        ...base,
        scope: scope === "keep" ? base.scope : scope,
        focus,
        opened: base.opened + 1,
      }
    }),
  when: searchable,
})

export const SEARCH_OPEN = kit.defineCommand({
  id: "search-open",
  shownToVisitors: true,
  title: "Search in the page",
  ...open("page", "find"),
})
export const SEARCH_OPEN_BOOK = kit.defineCommand({
  id: "search-open-book",
  shownToVisitors: true,
  title: "Search in the book",
  ...open("book", "find"),
  // ブックの外のページには、ブックの全部を探す範囲が無い
  when: ctx => searchable(ctx) && ctx.book !== NO_BOOK,
})
export const SEARCH_OPEN_REPLACE = kit.defineCommand({
  id: "search-open-replace",
  title: "Search and replace",
  ...open("keep", "replace"),
})

// 今の当たり（無ければ開いているページの頭）から向き direction の次の当たりへ移る（ほかのページならそのページを開く）
function step(ctx: CommandContext, a: CommandActions, direction: "forward" | "backward") {
  const search = searchOf(ctx)
  if (search === NO_STATE || !searchable(ctx)) return
  const pages = hitsIn(ctx.catalog, within(ctx), search.query, search.scope, hereId(ctx))
  if (pages === "bad-pattern") return
  const cur = search.current
  const from: SearchFrom =
    cur === "none"
      ? { page: hereId(ctx), piece: "none", at: direction === "forward" ? 0 : Number.POSITIVE_INFINITY }
      : spotFrom(cur, direction === "forward" ? "after-start" : "start")
  const next = stepHit(pages, from, direction, search.wrap)
  if (next === "none") return
  a.updatePluginState(SEARCH_STATE, () => ({ ...search, current: next }))
  if (next.page !== hereId(ctx)) a.openPage(next.page)
}
export const SEARCH_NEXT = kit.defineCommand({
  id: "search-next",
  shownToVisitors: true,
  title: "Next hit",
  run: (ctx, a) => step(ctx, a, "forward"),
  when: opened,
})
export const SEARCH_PREVIOUS = kit.defineCommand({
  id: "search-previous",
  shownToVisitors: true,
  title: "Previous hit",
  run: (ctx, a) => step(ctx, a, "backward"),
  when: opened,
})

// 閉じる。今の当たりは、ビューが選べるように searchPick に残す。当たりを物ごとに光らせるページ（byOwner）なら、今の当たりの物を選ぶ
export const SEARCH_CLOSE = kit.defineCommand({
  id: "search-close",
  shownToVisitors: true,
  title: "Close search",
  run: (ctx, a) => {
    const search = searchOf(ctx)
    a.resetPluginState(SEARCH_STATE)
    if (search === NO_STATE || search.current === "none") return
    const cur = search.current
    a.updatePluginState(SEARCH_PICK_STATE, now => ({ ...cur, n: (now === NO_STATE ? 0 : now.n) + 1 }))
    const page = within(ctx).find(p => p.id === cur.page)
    const searchable = searchableOf(ctx.catalog, page)
    if (cur.page === hereId(ctx) && searchable !== "none" && searchable.byOwner) a.select([ownerOfPiece(cur.piece)])
  },
  when: opened,
})

// 今の当たりを置き換えられないか（置き換えを持たないプレゼンテーション〈HTML のページなど〉の当たりか、装飾の記号をまたぐ・表のセルなど、替えられない当たり）
function currentUnreplaceable(ctx: CommandContext): boolean {
  const search = searchOf(ctx)
  if (search === NO_STATE || search.current === "none") return false
  const cur = search.current
  const page = within(ctx).find(p => p.id === cur.page)
  return page !== undefined && !replaceable(ctx.catalog, page, search.query, cur, search.replacement)
}

// text-replace の、探す字と切り替え・置き換える字の引数
const replaceArgs = (search: SearchOpen) => ({
  find: search.query.text,
  caseSensitive: search.query.caseSensitive,
  regex: search.query.regex,
  replacement: search.replacement,
})

// 今の当たりを置き換えて、次の当たりへ移る（今の当たりが無いか、もう当たりでなければ、置き換えずに次の当たりへ移るだけ）。
// 今の当たりが置き換えられない間は押せない（「全部置換」は、置き換えられる当たりだけを替える）
export const SEARCH_REPLACE_ONE = kit.defineCommand({
  id: "search-replace-one",
  title: "Replace one",
  performs: [TEXT_REPLACE.id],
  permissionScope: ctx => {
    const search = searchOf(ctx)
    const cur = search === NO_STATE ? "none" : search.current
    return { page: cur !== "none" ? cur.page : hereId(ctx) }
  },
  run: (ctx, a) => {
    const search = searchOf(ctx)
    if (search === NO_STATE || !searchable(ctx)) return
    const { replace, next } = replaceOneStep(ctx.catalog, within(ctx), search, hereId(ctx))
    if (replace !== "none") {
      const hit = { piece: replace.piece, start: replace.start, end: replace.end }
      if (!a.perform(TEXT_REPLACE.id, { ...replaceArgs(search), hit }, { page: replace.page }).ok) return
    }
    a.updatePluginState(SEARCH_STATE, () => ({ ...search, current: next }))
    if (next !== "none" && next.page !== hereId(ctx)) a.openPage(next.page)
  },
  when: opened,
  enabled: ctx => !currentUnreplaceable(ctx),
})

// 範囲の当たりを全部置き換える（範囲がブック全体なら、当たりのある全部のページ。同じ処理の中で行うので、元に戻す 1 回で全部戻る）
export const SEARCH_REPLACE_ALL = kit.defineCommand({
  id: "search-replace-all",
  title: "Replace all",
  performs: [TEXT_REPLACE.id],
  permissionScope: ctx => (searchScopeOf(ctx) === "book" ? { allPages: true } : { page: hereId(ctx) }),
  run: (ctx, a) => {
    const search = searchOf(ctx)
    if (search === NO_STATE || !searchable(ctx)) return
    const pages = hitsIn(ctx.catalog, within(ctx), search.query, search.scope, hereId(ctx))
    if (pages === "bad-pattern") return
    for (const p of pages)
      if (p.hits.some(h => replaceable(ctx.catalog, p.page, search.query, h, search.replacement)))
        a.perform(TEXT_REPLACE.id, replaceArgs(search), { page: p.page.id })
    a.updatePluginState(SEARCH_STATE, () => ({ ...search, current: "none" as const }))
  },
  when: opened,
})

export const SEARCH_COMMANDS = [
  SEARCH_OPEN,
  SEARCH_OPEN_BOOK,
  SEARCH_OPEN_REPLACE,
  SEARCH_NEXT,
  SEARCH_PREVIOUS,
  SEARCH_CLOSE,
  SEARCH_REPLACE_ONE,
  SEARCH_REPLACE_ALL,
] as const

// 検索ダイアログの入力Formが名乗るキーの範囲（Enter・Shift+Enter で次・前、Escape で閉じる）
export const SEARCH_KEY_SCOPE = kit.defineKeyScope({ id: "search", title: "Search", commandsFrom: "stage" })

export const SEARCH_KEYS = [
  kit.defineKey({ id: "search-open-mod-f", key: "Mod+F", command: SEARCH_OPEN.id, scope: "stage" }),
  kit.defineKey({
    id: "search-open-book-mod-shift-f",
    key: "Mod+Shift+F",
    command: SEARCH_OPEN_BOOK.id,
    scope: "stage",
  }),
  kit.defineKey({
    id: "search-open-replace-mod-alt-f",
    key: "Mod+Alt+F",
    command: SEARCH_OPEN_REPLACE.id,
    scope: "stage",
  }),
  kit.defineKey({ id: "search-next-f3", key: "F3", command: SEARCH_NEXT.id, scope: "stage" }),
  kit.defineKey({ id: "search-previous-shift-f3", key: "Shift+F3", command: SEARCH_PREVIOUS.id, scope: "stage" }),
  kit.defineKey({ id: "search-next-enter", key: "Enter", command: SEARCH_NEXT.id, scope: SEARCH_KEY_SCOPE.id }),
  kit.defineKey({
    id: "search-previous-shift-enter",
    key: "Shift+Enter",
    command: SEARCH_PREVIOUS.id,
    scope: SEARCH_KEY_SCOPE.id,
  }),
  kit.defineKey({ id: "search-next-in-f3", key: "F3", command: SEARCH_NEXT.id, scope: SEARCH_KEY_SCOPE.id }),
  kit.defineKey({
    id: "search-previous-in-shift-f3",
    key: "Shift+F3",
    command: SEARCH_PREVIOUS.id,
    scope: SEARCH_KEY_SCOPE.id,
  }),
  kit.defineKey({ id: "search-close-escape", key: "Escape", command: SEARCH_CLOSE.id, scope: SEARCH_KEY_SCOPE.id }),
]
export { type ItemSearchDef, itemsSearch, type PropsChange, SEARCH_REPLACE_CHECK } from "./items"
export type { PieceEdits, SearchableDef, SearchChange, SearchEdit, SearchPiece } from "./search"
export { innerOfPiece, ownedPiece, ownerOfPiece, pageTextOf } from "./search"
export { shapesText } from "./shape-text"
export { type SEARCH_AT_STATE, type SEARCH_PICK_STATE, type SEARCH_STATE, SEARCH_STATES } from "./state"
export { TEXT_REPLACE } from "./text-replace"
