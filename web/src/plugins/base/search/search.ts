import type { ActionId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import { pageType } from "../../../core/core-catalog"
import type { Page } from "../../../core/schema/book"
import { plainText, type RichMarks, richEdits } from "../text/rich"
import { findAll, replacedText, replaceOne, type SearchHit, type SearchQuery } from "./find"
import type { SearchOpen, SearchSpot } from "./state"

// 探す文字の検索単位: ページの中の、続けて探す文字の 1 まとまり（当たりは検索単位をまたがない）。piece はページの中で一意な名前で、
// 置き換えたあとも同じ物を指すように、プレゼンテーションが形・行・節の id やフィールドの名前から作る
// marks は文字の書き方: none はただの字、rich・rich-heads は base の文字の装飾（**太字**・{色:文字} など。rich-heads は行頭の点・番号も）を含む字（探すのは記号を外した字で、
// 当たりの位置も記号を外した字の中。替え方は base が本文の中の位置に戻して渡し、記号をまたぐ当たりは替えない）
export interface SearchPiece {
  piece: string
  text: string
  marks: "none" | RichMarks
}

// 検索単位の文字の [start, end) を text に替える
export interface SearchEdit {
  start: number
  end: number
  text: string
}

// 検索単位 piece の替え方: 替え方の並び edits（重ならず、頭の順）と、それを当てた後の検索単位の文字 after
export interface PieceEdits {
  piece: string
  edits: readonly SearchEdit[]
  after: string
}

// 置き換えでページに行う、ページが対象のアクションとその引数（base の text-replace が、アクションデリゲートで行う）
export interface SearchChange {
  action: ActionId
  args: unknown
}

// ページの中の物（節・行・アイテムなど。id は「/」を含まない）ごとに文字を持つページの、検索単位の名前: 物の id と、物の中の検索単位の名前 inner を「/」でつなぐ
export const ownedPiece = (owner: string, inner: string): string => `${owner}/${inner}`
// 検索単位の名前の、物の id（最初の「/」まで）と、物の中の検索単位の名前（そのあと）
export const ownerOfPiece = (piece: string): string => piece.slice(0, piece.indexOf("/"))
export const innerOfPiece = (piece: string): string => piece.slice(piece.indexOf("/") + 1)

// 文字 text に替え方 edits（重ならず、頭の順）を当てた文字
const withEdits = (text: string, edits: readonly SearchEdit[]): string => {
  let out = ""
  let last = 0
  for (const e of edits) {
    out += text.slice(last, e.start) + e.text
    last = e.end
  }
  return out + text.slice(last)
}

// 検索単位 p の探す字（装飾を含む字なら、記号を外した字）
const searchedText = (p: SearchPiece): string => (p.marks === "none" ? p.text : plainText(p.text, p.marks))

// 検索単位 p の、探す字の中の替え方 edits を、検索単位の字の中の替え方にした物（装飾の記号をまたぐなど、替えると見える字が替え方のとおりにならなければ none）
function pieceEdits(p: SearchPiece, edits: readonly SearchEdit[]): PieceEdits | "none" {
  if (p.marks === "none") return { piece: p.piece, edits, after: withEdits(p.text, edits) }
  const mapped = richEdits(p.text, edits, p.marks)
  if (mapped === "none") return "none"
  const after = withEdits(p.text, mapped)
  return plainText(after, p.marks) === withEdits(plainText(p.text, p.marks), edits)
    ? { piece: p.piece, edits: mapped, after }
    : "none"
}

// プレゼンテーションのフィールド search の値（base が拡張ポイントに書き足す）: ページの探す文字の検索単位の並び（ページの中の順）と、検索単位を替えるアクション
export interface SearchableDef {
  piecesOf(page: Page, catalog: CoreCatalog): readonly SearchPiece[]
  // 検索単位の替え方 edits のアクション。替えられない替え方があれば（装飾の記号をまたぐなど）none。
  // 無ければ、そのプレゼンテーションのページの当たりは置き換えない
  replaceIn?(page: Page, edits: PieceEdits, catalog: CoreCatalog): SearchChange | "none"
  // 検索単位の名前を ownedPiece（物の id/物の中の名前）で付け、当たりを物ごとに光らせるか（ページのビューが useSearchLit で物を光らせ、
  // base が今の当たりの物を見える所へ寄せ、検索ダイアログを閉じたらその物を選ぶ）。無ければ、ビューが文字の範囲を光らせる（useSearchHits・useSearchPick）
  byOwner?: true
}

declare module "../../../core/catalog" {
  interface PresentationExtras {
    // ページの文字を探せるプレゼンテーションの、探し方と替え方（無ければ、そのプレゼンテーションのページは探せない）
    search?: SearchableDef
  }
}

// ページ page が探せるなら、そのタイプのプレゼンテーションの search（探せなければ none）
export function searchableOf(
  catalog: CoreCatalog,
  page: Pick<Page, "type"> | null | undefined,
): SearchableDef | "none" {
  if (!page) return "none"
  const presentation = pageType(catalog, page.type).presentation
  return (presentation ? catalog.presentations.get(presentation)?.search : undefined) ?? "none"
}

// ページ page の文字（題と、検索単位の名前と字を順に並べた物）。探せないタイプのページは、文字が分からないので unknown
export function pageTextOf(catalog: CoreCatalog, page: Page): readonly string[] | "unknown" {
  const searchable = searchableOf(catalog, page)
  if (searchable === "none") return "unknown"
  return [page.title, ...searchable.piecesOf(page, catalog).flatMap(p => [p.piece, p.text])]
}

// 検索単位の中の当たり
export interface PieceHit extends SearchHit {
  piece: string
}

// ページ 1 枚の当たり: 検索単位の並び pieces（ページの中の順の名前）と、検索単位の順・頭の順の当たり
export interface PageHits {
  page: Page
  pieces: readonly string[]
  hits: readonly PieceHit[]
}

// ページ page の、探す字 query の当たり（正規表現が読めなければ bad-pattern）
function pageHits(searchable: SearchableDef, catalog: CoreCatalog, page: Page, query: SearchQuery) {
  const pieces = searchable.piecesOf(page, catalog)
  const hits: PieceHit[] = []
  for (const p of pieces) {
    const { piece } = p
    const found = findAll(searchedText(p), query)
    if (found.kind === "bad-pattern") return "bad-pattern"
    hits.push(...found.hits.map(h => ({ piece, ...h })))
  }
  return { page, pieces: pieces.map(p => p.piece), hits }
}

// 探せるページの全部 within（開いているブックのページ。ブックの外のページを開いていれば、そのページだけ）のうち、探す範囲のページごとの当たり
// （page なら開いているページ opened だけ。opened はページを開いていなければ NO_PAGE。正規表現が読めなければ bad-pattern）
export function hitsIn(
  catalog: CoreCatalog,
  within: readonly Page[],
  query: SearchQuery,
  scope: "page" | "book",
  opened: string,
): PageHits[] | "bad-pattern" {
  const pages = within.filter(p => scope === "book" || p.id === opened)
  const out: PageHits[] = []
  for (const page of pages) {
    const searchable = searchableOf(catalog, page)
    if (searchable === "none") continue // 探せないタイプのページは飛ばす
    const found = pageHits(searchable, catalog, page, query)
    if (found === "bad-pattern") return "bad-pattern"
    out.push(found)
  }
  return out
}

// 探す所: ページ page の、検索単位 piece の位置 at（piece が none なら、ページの頭か〈at が 0〉終わり〈at が Infinity〉）
export interface SearchFrom {
  page: string
  piece: string | "none"
  at: number
}

// 今の当たり spot の頭・終わりの所
export const spotFrom = (spot: SearchSpot, at: "start" | "end" | "after-start"): SearchFrom => ({
  page: spot.page,
  piece: spot.piece,
  at: at === "start" ? spot.start : at === "end" ? spot.end : spot.start + 1,
})

// 当たり hit が、ページの中の所 from より後ろ（at 以上）か。from の検索単位がページに無ければ、ページの頭（at が 0）か終わりとして比べる
function after(p: PageHits, hit: PieceHit, from: SearchFrom): boolean {
  const mine = p.pieces.indexOf(hit.piece)
  const theirs = from.piece === "none" ? -1 : p.pieces.indexOf(from.piece)
  if (theirs === -1) return from.at === 0
  return mine > theirs || (mine === theirs && hit.start >= from.at)
}

// 今の所 from から向き direction に進んだ次の当たり（無ければ none）。ページの並びの順にページをまたいで進み、
// 端を越えたら wrap なら反対の端から（ページが 1 つなら、そのページの中で回る）
export function stepHit(
  pages: readonly PageHits[],
  from: SearchFrom,
  direction: "forward" | "backward",
  wrap: boolean,
): SearchSpot | "none" {
  const here = pages.findIndex(p => p.page.id === from.page)
  const all = pages.flatMap((p, i) => p.hits.map(hit => ({ i, p, hit })))
  const ahead = (x: { i: number; p: PageHits; hit: PieceHit }) => {
    if (x.i !== here) return direction === "forward" ? x.i > here : x.i < here
    const later = after(x.p, x.hit, from)
    return direction === "forward" ? later : !later
  }
  const inOrder = direction === "forward" ? all : [...all].reverse()
  const next = inOrder.find(ahead) ?? (wrap ? inOrder[0] : undefined)
  return next ? { page: next.p.page.id, piece: next.hit.piece, start: next.hit.start, end: next.hit.end } : "none"
}

// ページ page の検索単位 piece（無ければ none）
function pieceOf(catalog: CoreCatalog, page: Page, piece: string): SearchPiece | "none" {
  const searchable = searchableOf(catalog, page)
  if (searchable === "none") return "none"
  return searchable.piecesOf(page, catalog).find(p => p.piece === piece) ?? "none"
}

// 検索単位の文字 text の当たり hits を replacement に置き換える替え方（替えられない当たりは除く。当たりでなくなった物も除く）
function editsOf(text: string, query: SearchQuery, hits: readonly SearchHit[], replacement: string): SearchEdit[] {
  return hits.flatMap(hit => {
    const to = replacedText(text, query, hit, replacement)
    return to === "none" ? [] : [{ start: hit.start, end: hit.end, text: to }]
  })
}

// ページ page の当たり hit（検索単位 piece の [start, end)）を、置き換えられるか（置き換えを持たないプレゼンテーションか、装飾をまたぐなどで替えられなければ false）
export function replaceable(
  catalog: CoreCatalog,
  page: Page,
  query: SearchQuery,
  hit: PieceHit,
  replacement: string,
): boolean {
  const searchable = searchableOf(catalog, page)
  const piece = pieceOf(catalog, page, hit.piece)
  if (searchable === "none" || !searchable.replaceIn || piece === "none") return false
  const edits = editsOf(searchedText(piece), query, [hit], replacement)
  const mapped = edits.length === 1 ? pieceEdits(piece, edits) : "none"
  return mapped !== "none" && searchable.replaceIn(page, mapped, catalog) !== "none"
}

// ページ page の当たり（only なら、その 1 つだけ）を replacement に置き換えるアクションの並び（検索単位ごとに 1 つと、その中で替える当たりの数 count。
// 置き換えられない当たりは飛ばす）。どれも元のページの値から作る（検索単位どうしは別の物なので、前の替え方が後の検索単位の文字を変えない）
export function replaceChanges(
  catalog: CoreCatalog,
  page: Page,
  query: SearchQuery,
  replacement: string,
  only?: PieceHit,
): (SearchChange & { count: number })[] {
  const searchable = searchableOf(catalog, page)
  if (searchable === "none" || !searchable.replaceIn) return []
  const replaceIn = searchable.replaceIn
  return searchable.piecesOf(page, catalog).flatMap(p => {
    if (only && only.piece !== p.piece) return []
    const text = searchedText(p)
    const found = findAll(text, query)
    if (found.kind !== "hits") return []
    const hits = only ? found.hits.filter(h => h.start === only.start && h.end === only.end) : found.hits
    // 1 つずつ替えられるかを確かめ、替えられる物だけをまとめて替える
    const edits = editsOf(text, query, hits, replacement).filter(e => {
      const one = pieceEdits(p, [e])
      return one !== "none" && replaceIn(page, one, catalog) !== "none"
    })
    const mapped = edits.length === 0 ? "none" : pieceEdits(p, edits)
    if (mapped === "none") return []
    const change = replaceIn(page, mapped, catalog)
    return change === "none" ? [] : [{ ...change, count: edits.length }]
  })
}

// 探す字や切り替えを変えたあとの今の当たり: 今の当たりの頭（無ければ開いているページ opened の頭）から先の最初の当たり（端からも探す。無ければ none）
function firstHitFrom(pages: readonly PageHits[], current: SearchSpot | "none", opened: string): SearchSpot | "none" {
  const from: SearchFrom = current === "none" ? { page: opened, piece: "none", at: 0 } : spotFrom(current, "start")
  return stepHit(pages, from, "forward", true)
}

// 当たりの並び pages の中に、spot と同じ当たりがあるか
const isHit = (pages: readonly PageHits[], spot: SearchSpot): boolean =>
  pages.some(
    p =>
      p.page.id === spot.page &&
      p.hits.some(h => h.piece === spot.piece && h.start === spot.start && h.end === spot.end),
  )

// 今の当たり current が、まだ当たりならそのまま（文字が変わって当たりでなくなっていれば none）
export const liveCurrent = (pages: readonly PageHits[], current: SearchSpot | "none"): SearchSpot | "none" =>
  current !== "none" && isHit(pages, current) ? current : "none"

// 検索ダイアログに出す数: 当たりの数と今の当たりの番号（1 から。無ければ 0）、ブック全体なら今の当たりのページの番号（1 から。無ければ 0）とページの数
export type SearchCount =
  | { kind: "bad-pattern" }
  | { kind: "count"; at: number; all: number; pages: { at: number; all: number } | "none" }

export function searchCount(
  catalog: CoreCatalog,
  within: readonly Page[],
  search: SearchOpen,
  opened: string,
): SearchCount {
  const pages = hitsIn(catalog, within, search.query, search.scope, opened)
  if (pages === "bad-pattern") return { kind: "bad-pattern" }
  const all = pages.flatMap(p => p.hits.map(h => ({ page: p.page.id, ...h })))
  const cur = liveCurrent(pages, search.current)
  const at =
    cur === "none" ? 0 : all.findIndex(h => h.page === cur.page && h.piece === cur.piece && h.start === cur.start) + 1
  const page = cur === "none" ? 0 : pages.findIndex(p => p.page.id === cur.page) + 1
  return {
    kind: "count",
    at,
    all: all.length,
    pages: search.scope === "book" ? { at: page, all: pages.length } : "none",
  }
}

// 検索 search を change で変えた物。探す字・切り替え・範囲が変われば、今の当たりを、今の当たりの頭から先の最初の当たりに選び直す
export function changedSearch(
  catalog: CoreCatalog,
  within: readonly Page[],
  search: SearchOpen,
  change: Partial<SearchOpen>,
  opened: string,
): SearchOpen {
  const next = { ...search, ...change }
  const requery = change.query !== undefined || (change.scope !== undefined && change.scope !== search.scope)
  if (!requery) return next
  const pages = hitsIn(catalog, within, next.query, next.scope, opened)
  return { ...next, current: pages === "bad-pattern" ? "none" : firstHitFrom(pages, search.current, opened) }
}

// 今の当たりの、置き換えたあとの次の当たり（置き換えた字の後ろから先。置き換えた字の中は探さない）と、置き換えるか（replace）。
// 今の当たりが無いか、もう当たりでないか、置き換えられない当たりなら、置き換えずに次の当たりへ移る（replace が none）
export function replaceOneStep(
  catalog: CoreCatalog,
  within: readonly Page[],
  search: SearchOpen,
  opened: string,
): { replace: SearchSpot | "none"; next: SearchSpot | "none" } {
  const pages = hitsIn(catalog, within, search.query, search.scope, opened)
  if (pages === "bad-pattern") return { replace: "none", next: "none" }
  const cur = liveCurrent(pages, search.current)
  const page = cur === "none" ? undefined : within.find(p => p.id === cur.page)
  const piece = cur === "none" || !page ? "none" : pieceOf(catalog, page, cur.piece)
  if (cur === "none" || !page || piece === "none") {
    const from: SearchFrom =
      search.current === "none" ? { page: opened, piece: "none", at: 0 } : spotFrom(search.current, "start")
    return { replace: "none", next: stepHit(pages, from, "forward", search.wrap) }
  }
  if (!replaceable(catalog, page, search.query, cur, search.replacement))
    return { replace: "none", next: stepHit(pages, spotFrom(cur, "end"), "forward", search.wrap) }
  const text = searchedText(piece)
  // 置き換えたあとの検索単位の文字で当たりを探し直し、置き換えた字の後ろから先へ進む
  const after = replaceOne(text, search.query, cur, search.replacement)
  const found = findAll(after, search.query)
  const replaced = pages.map(p =>
    p.page.id === page.id
      ? {
          ...p,
          hits: [
            ...p.hits.filter(h => h.piece !== cur.piece),
            ...(found.kind === "hits" ? found.hits.map(h => ({ piece: cur.piece, ...h })) : []),
          ].sort((a, b) => p.pieces.indexOf(a.piece) - p.pieces.indexOf(b.piece) || a.start - b.start),
        }
      : p,
  )
  const end = cur.end + after.length - text.length
  return {
    replace: cur,
    next: stepHit(replaced, { page: page.id, piece: cur.piece, at: end }, "forward", search.wrap),
  }
}
