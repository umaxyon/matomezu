import { NO_STATE } from "../../../core/def/plugin-state"
import { type CommandActions, type CommandContext, NO_BOOK, NO_PAGE } from "../../../store/commands/def"
import { kit } from "../kit"
import { PAGE_UPDATE } from "../pages/page-update"
import { hasOpenedPage, openedPagesOf } from "../utils/opened-page"
import { hitsIn, replaceAllArgs, replaceOneStep, searchableOf, stepHit } from "./search"
import {
  NEW_SEARCH,
  SEARCH_PICK_STATE,
  SEARCH_STATE,
  type SearchOpen,
  type SearchSpot,
  searchHere,
  searchOf,
} from "./state"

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
  const from =
    cur === "none"
      ? {
          page: hereId(ctx) ?? "",
          at: direction === "forward" ? 0 : Number.POSITIVE_INFINITY,
        }
      : { page: cur.page, at: direction === "forward" ? cur.start + 1 : cur.start }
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

// 閉じる。今の当たりは、ビューが選べるように searchPick に残す
export const SEARCH_CLOSE = kit.defineCommand({
  id: "search-close",
  shownToVisitors: true,
  title: "Close search",
  run: (ctx, a) => {
    const search = searchOf(ctx)
    a.resetPluginState(SEARCH_STATE)
    if (search === NO_STATE || search.current === "none") return
    a.updatePluginState(SEARCH_PICK_STATE, now => ({
      ...(search.current as SearchSpot),
      n: (now === NO_STATE ? 0 : now.n) + 1,
    }))
  },
  when: opened,
})

// 今の当たりのページが置き換えを持たない（検索の edit の無いプレゼンテーション。HTML のページなど）か
function currentUnreplaceable(ctx: CommandContext): boolean {
  const search = searchOf(ctx)
  if (search === NO_STATE || search.current === "none") return false
  const at = search.current.page
  const searchable = searchableOf(
    ctx.catalog,
    within(ctx).find(p => p.id === at),
  )
  return searchable !== "none" && !searchable.edit
}

// 今の当たりを置き換えて、次の当たりへ移る（今の当たりが無いか、もう当たりでなければ、置き換えずに次の当たりへ移るだけ）。
// 今の当たりが置き換えを持たないページにある間は押せない（「全部置換」は、置き換えを持つページだけを替える）
export const SEARCH_REPLACE_ONE = kit.defineCommand({
  id: "search-replace-one",
  title: "Replace one",
  performs: [PAGE_UPDATE.id],
  permissionScope: ctx => {
    const search = searchOf(ctx)
    const cur = search === NO_STATE ? "none" : search.current
    return { page: cur !== "none" ? cur.page : (hereId(ctx) ?? undefined) }
  },
  run: (ctx, a) => {
    const search = searchOf(ctx)
    if (search === NO_STATE || !searchable(ctx)) return
    const { args, next } = replaceOneStep(ctx.catalog, within(ctx), search, hereId(ctx))
    if (args !== "none" && !a.perform(PAGE_UPDATE.id, { fields: args.fields }, { page: args.page }).ok) return
    a.updatePluginState(SEARCH_STATE, () => ({ ...search, current: next }))
    if (next !== "none" && next.page !== hereId(ctx)) a.openPage(next.page)
  },
  when: opened,
  enabled: ctx => !currentUnreplaceable(ctx),
})

// 範囲の当たりを全部置き換える（範囲がブック全体なら全部のページ。同じ処理の中で行うので、元に戻す 1 回で全部戻る）
export const SEARCH_REPLACE_ALL = kit.defineCommand({
  id: "search-replace-all",
  title: "Replace all",
  performs: [PAGE_UPDATE.id],
  permissionScope: ctx => (searchScopeOf(ctx) === "book" ? { allPages: true } : { page: hereId(ctx) ?? undefined }),
  run: (ctx, a) => {
    const search = searchOf(ctx)
    if (search === NO_STATE || !searchable(ctx)) return
    const pages = within(ctx).filter(p => search.scope === "book" || p.id === hereId(ctx))
    for (const page of pages) {
      const args = replaceAllArgs(ctx.catalog, page, search.query, search.replacement)
      if (args !== "none") a.perform(PAGE_UPDATE.id, { fields: args.fields }, { page: args.page })
    }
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
export type { SearchableDef } from "./search"
export { type SEARCH_AT_STATE, type SEARCH_PICK_STATE, type SEARCH_STATE, SEARCH_STATES } from "./state"
