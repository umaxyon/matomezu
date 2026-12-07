// 画面の履歴の段の置き直し: 画面の履歴の段が変えたページとフォルダごとに、変えた所（フィールドごと・id の並びは id ごと・改行を含む文字列は行ごと。core/patch.ts）だけを、
// 前か後の値に置き直す。置き直す値（Patch）は画面の履歴の段だけから決まり、所ごとに反対側の値も持つ。今の表の上で行い、画面の履歴の段が書いた値のままの所だけを置き直す
// （その間にほかで変わった所は、画面の履歴の段が変えた所に重ならなければ残し、重なれば断る。無かった行を丸ごと置く値は、同じ中身の行が今在れば飛ばし、違えば断る。base/utils/restored-tables.ts の restoredTables）
import { z } from "zod"
import type { Declined } from "../../../core/def/action"
import { isHiddenPage, type Library, META_KEYS } from "../../../core/folders"
import { libraryOf, tablesOf } from "../../../core/folders-books"
import { rowChanges } from "../../../core/folders-changes"
import type { RowPatches } from "../../../core/folders-restore"
import { inTrash, type Outermost, outsideBinderIn, outsidePageIn } from "../../../core/folders-tree"
import { changesByOutermost, type RowChange } from "../../../core/history"
import { idInText } from "../../../core/id-in-text"
import type { Books } from "../../../core/library"
import { type ListPatch, type Patch, patchOf } from "../../../core/patch"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import { isNotRestored, notRestoredDeclined, restoredTables } from "../utils/restored-tables"

// ブック books の表に、ページとフォルダごとの置き直す値 patches を行って組み直した一覧（変わらなかったブックは同じ値のまま。組めないブックは入らない）
function withRowPatches(books: readonly Book[], patches: RowPatches): Readonly<Record<string, Book>> | null {
  const next = restoredTables(tablesOf(books), patches)
  return isNotRestored(next) ? null : libraryOf(next)
}

// 置き直しても何も変わらないこと（もう、置き直す側の値になっている）: 置き直す関数が返す値と、置き直しのアクションが断るときの断りの種類
export const UNCHANGED = "unchanged"
export const REVERT_UNCHANGED = kit.name("revert-unchanged")
export const DECLINED_UNCHANGED = { declined: "there is nothing to put back", kind: REVERT_UNCHANGED }
// 置き直す値が、隠しページの中身を置き直す（隠しページは無い物なので、中身を戻せない）断りの種類
export const REVERT_HIDDEN_PAGE = kit.name("revert-hidden-page")
// アクションの答え result が、置き直しても何も変わらないという断りか
export const isRevertUnchanged = (result: { ok: boolean; reason?: string; kind?: string | symbol }): boolean =>
  !result.ok && result.reason === "refused" && result.kind === REVERT_UNCHANGED

export const PatchSchema: z.ZodType<Patch> = z.lazy(() => {
  const list = z.array(z.strictObject({ id: z.string().min(1), index: z.number().int(), patch: PatchSchema }))
  const ids = z.array(z.string().min(1))
  return z.union([
    z.strictObject({ set: z.unknown(), was: z.unknown().optional() }),
    z.strictObject({ absent: z.literal(true), was: z.unknown() }),
    z.strictObject({ fields: z.record(z.string(), PatchSchema) }),
    z.strictObject({ list }),
    z.strictObject({ list, order: ids, was: ids, moved: ids }),
    z.strictObject({ text: z.strictObject({ from: z.string(), to: z.string() }) }),
  ])
}) as z.ZodType<Patch>

// 置き直しの引数: 画面の履歴の段が変えた物を持つステージエントリ（outermosts。ブックか、ブックの外のページ・バインダ）と、ページとフォルダごとの置き直す値
export const RevertArgs = z.strictObject({
  outermosts: z
    .array(
      z.strictObject({
        kind: z.enum(["book", "page", "binder"]),
        id: z.string().min(1),
      }) satisfies z.ZodType<Outermost>,
    )
    .min(1),
  pages: z.record(z.string(), PatchSchema),
  folders: z.record(z.string(), PatchSchema),
})
export type RevertArgs = z.output<typeof RevertArgs>

const listOf = (p: Patch | undefined): readonly ListPatch[] => (p && "list" in p ? p.list : [])

// 置き直すページと、その中で置き直す最上位のアイテム（ページを丸ごと足す・無くすなら undefined）
export function restoredPages(pages: RevertArgs["pages"]): { id: string; items: readonly string[] | undefined }[] {
  return Object.entries(pages).map(([id, p]) => ({
    id,
    items: "fields" in p ? listOf(p.fields.items).map(i => i.id) : undefined,
  }))
}

// 変わる前後の表 rows を、to の側（"before" なら前、"after" なら後）へ置き直す値（どちらの側も同じ物は入れない）
export function patchesToward<T>(
  rows: Readonly<Record<string, RowChange<T>>>,
  to: "before" | "after",
): Record<string, Patch> {
  const from = to === "before" ? "after" : "before"
  const value = (v: T | "none") => (v === "none" ? undefined : v)
  const out: Record<string, Patch> = {}
  for (const [id, row] of Object.entries(rows)) {
    const p = patchOf(value(row[from]), value(row[to]))
    if (p) out[id] = p
  }
  return out
}

// ブックの全部 all のうちのブック books を、ページとフォルダごとの置き直す値 patches で置き直した全部（変わらなかったブックは同じ値のまま）。
// books のどれかが無い・置き直す所がほかの変更とぶつかる・置き直すと組めなくなるか、books のほかのブックが変わる・ブックが増える・減るなら null
export function restoredBooks(all: Books, books: readonly string[], patches: RowPatches): Books | null {
  if (!books.every(id => all[id] !== undefined)) return null
  const next = withRowPatches(Object.values(all), withoutHiding(patches))
  return next && onlyChanged(all, next, books) ? next : null
}

// 書庫 library に、ステージエントリ e が名指した種類のとおりに在るか（ブックは、ゴミ箱の外のブックの行。ページは、開けるブックの外のページ。バインダは、開けるブックの外のバインダ）
const standsIn = (library: Library, e: Outermost): boolean => {
  if (e.kind === "book") return library.folders[e.id]?.folderRole === "book" && !inTrash(library.folders, e.id)
  return (e.kind === "page" ? outsidePageIn(library, e.id) : outsideBinderIn(library, e.id)) !== undefined
}

// 置き直す値 patches から、ページメタの hidden を置き直す所を除いた物（隠しページにする・戻すのは、画面の履歴の戻しでは戻らない。
// 隠しページかを変えてよいのは where "hide" を名乗るアクションだけで、置き直しは名乗らない。除いて何も残らないページは、置き直す値から外す）
const HIDDEN_FIELD = "hidden"
function withoutHiding(patches: RowPatches): RowPatches {
  const hiding = Object.entries(patches.pages).filter(([, p]) => "fields" in p && HIDDEN_FIELD in p.fields)
  if (hiding.length === 0) return patches
  const pages: Record<string, Patch> = { ...patches.pages }
  for (const [id, p] of hiding) {
    const { [HIDDEN_FIELD]: _, ...fields } = (p as { fields: Readonly<Record<string, Patch>> }).fields
    if (Object.keys(fields).length === 0) delete pages[id]
    else pages[id] = { fields }
  }
  return { pages, folders: patches.folders }
}

// 置き直す値 patches が中身（ページメタでない所）を置き直す、書庫 library の隠しページの id（無ければ undefined。隠しページは無い物なので、中身を戻せない。
// 行ごと消すのは、入れ物ごと消す段のやり直しなので、断らない）
const META_FIELDS: ReadonlySet<string> = new Set(META_KEYS)
function hiddenContentIn(library: Library, patches: RowPatches): string | undefined {
  const content = (p: Patch) =>
    !("absent" in p) && (!("fields" in p) || Object.keys(p.fields).some(k => !META_FIELDS.has(k)))
  return Object.entries(patches.pages).find(([id, p]) => isHiddenPage(library.pages[id]) && content(p))?.[0]
}

// 書庫 library のステージエントリ outermosts を、patches で置き直した書庫。置き直しても何も変わらなければ UNCHANGED。
// outermosts のどれかが名指した種類のとおりに在らない（置き直す前・置き直したあと）・restoredTables が置き直せない・
// outermosts のほかの物（どのステージエントリにも入らない行も）が変わるなら、その断り
export function restoredLibrary(
  library: Library,
  outermosts: readonly Outermost[],
  patches: RowPatches,
): Library | typeof UNCHANGED | Declined {
  const missing = outermosts.find(e => !standsIn(library, e))
  if (missing)
    return { declined: `outermosts: there is no ${missing.kind} ${idInText(missing.id)} to put back as named` }
  const kept = withoutHiding(patches)
  const hidden = hiddenContentIn(library, kept)
  if (hidden !== undefined)
    return { declined: `pages: there is no page ${idInText(hidden)} to put back`, kind: REVERT_HIDDEN_PAGE }
  const next = restoredTables(library, kept)
  if (next === library) return UNCHANGED
  if (isNotRestored(next)) return notRestoredDeclined(next)
  const gone = outermosts.find(e => !standsIn(next, e))
  if (gone)
    return {
      declined: `outermosts: putting it back leaves no ${gone.kind} ${idInText(gone.id)} as named (it changes where that entry is)`,
    }
  const changes = rowChanges(library, next)
  const within = changesByOutermost(library, next, changes)
  const rows = (c: { pages: object; folders: object }) => Object.keys(c.pages).length + Object.keys(c.folders).length
  const named = outermosts.map(e => e.id)
  const placed = Object.values(within).reduce((n, c) => n + rows(c), 0)
  return placed === rows(changes) && Object.keys(within).every(id => named.includes(id))
    ? next
    : { declined: "putting it back changes entries outside outermosts" }
}

// ブックの全部が was から next へ、増えも減りもせず、変わったのがブック books だけか
function onlyChanged(was: Books, next: Books, books: readonly string[]): boolean {
  if (Object.keys(next).length !== Object.keys(was).length) return false
  return Object.values(was).every(b => {
    const now = next[b.id]
    return now !== undefined && (now === b || books.includes(b.id))
  })
}
