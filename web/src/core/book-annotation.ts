// ブックのアノテーション: ブックか、ブックの外のバインダそれ自身に結び付くアノテーション（宛先 on.book）。
// 並びはブックかバインダの id → 並び（ページのアノテーションと同じ Annotations の形。1 つも無い物は持たなくてよい）。
// 結び付く物は、そのブックかバインダの id だけ（中の物にはページのアノテーションを付ける）。付けられるのは、種類の定義が onBooks を名乗った種類だけ
import { type Annotation, type Annotations, BRIEF_LIMIT, isIdAnchor, shapeFits } from "./annotation"
import { briefLine } from "./brief"
import type { CoreCatalog } from "./core-catalog"
import { type Folders, isOpenRole, type TableChanges } from "./folders"
import { foldersOver, inTrash } from "./folders-tree"
import { recipientOf } from "./mediator"
import { REMOVED } from "./records"

// ブックのアノテーションの読み口: id のブックかバインダの並び（無ければ空）
export type BookAnnotationsOf = (book: string) => readonly Annotation[]

// 並び all を読む読み口
export const bookAnnotationsIn =
  (all: Annotations): BookAnnotationsOf =>
  book =>
    all[book] ?? []

// 種類 annotation を、ブックのアノテーションにできるか（種類が機能台帳にあり、onBooks を名乗る）
export const bookAnnotationAllowed = (catalog: CoreCatalog, annotation: string): boolean =>
  catalog.annotations.get(annotation)?.onBooks === true

// 1 つのアノテーションが、id が book のブックかバインダで決まりを守っているか: 形が合い、ブックに付けられる種類で、結び付く物がどれもそのブックかバインダの id
export const bookFits = (catalog: CoreCatalog, book: string, a: Annotation): boolean =>
  shapeFits(catalog, a) &&
  bookAnnotationAllowed(catalog, a.annotation) &&
  a.anchors.every(x => isIdAnchor(x) && x === book)

// アクションが返した、id が book のブックかバインダの並び after が決まりを守っているか: id が重ならず、前の並び before から足した・変えた物はどれも bookFits。
// 前からあって変えていない物は見ない
export function bookAnnotationsSettle(
  catalog: CoreCatalog,
  book: string,
  before: readonly Annotation[],
  after: readonly Annotation[],
): boolean {
  if (new Set(after.map(a => a.id)).size !== after.length) return false
  const kept = new Set(before)
  return after.every(a => kept.has(a) || bookFits(catalog, book, a))
}

// id が、フォルダ folders でブックのアノテーションを持てる物（ゴミ箱の中に無いブックか、ブックの外のバインダ）か。
// 中が隠しページだけのバインダも持てる物とする（無い物として扱うが、アノテーションは残す）
export function annotatableIn(folders: Folders, id: string): boolean {
  const folder = folders[id]
  if (!folder || inTrash(folders, id)) return false
  if (folder.folderRole === "book") return true
  return folder.folderRole === "binder" && isOpenRole(foldersOver(folders, id)[0]?.folderRole)
}

// 書庫のフォルダの変わり changes で、ブックのアノテーションを持てなくなった物の id（行う前のフォルダ before、後のフォルダ after）。
// 見るのは、変わったフォルダと、行う前にその中に在ったフォルダ（ゴミ箱に入れたフォルダの中のブックなど）
export function annotatableGone(before: Folders, after: Folders, changes: TableChanges): string[] {
  const seen = new Set<string>()
  const walk = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const r of before[id]?.lineup ?? []) if (r.kind !== "page") walk(r.id)
  }
  for (const [id, row] of Object.entries(changes.folders)) {
    walk(id)
    if (row !== REMOVED) for (const r of row.lineup) if (r.kind !== "page") walk(r.id)
  }
  return [...seen].filter(id => annotatableIn(before, id) && !annotatableIn(after, id))
}

// id が book のブックかバインダのアノテーションの、AI に見せる並び（付いているブックかバインダ book と、AI の応えを待っているか awaits と、送り先 workroom を添えた物）と、
// 待っている物を知らせる 1 行（アノテーションの id → 1 行）。決まりを守らない物は待たず、1 行も無い
export function bookAnnotationsForAi(
  catalog: CoreCatalog,
  book: string,
  annotations: readonly Annotation[],
): { annotations: unknown[]; briefs: Record<string, string> } {
  const briefs: Record<string, string> = {}
  const list = annotations.map(a => {
    const def = catalog.annotations.get(a.annotation)
    const fit = bookFits(catalog, book, a)
    const awaits = def?.awaits !== undefined && fit && def.awaits(a.props)
    const workroom = fit ? recipientOf(catalog, a) : undefined
    const line = fit && def?.aiBrief ? briefLine(def.aiBrief(a.props), BRIEF_LIMIT) : ""
    if (line !== "") briefs[a.id] = line
    return { ...a, book, awaits, ...(workroom !== undefined ? { workroom } : {}) }
  })
  return { annotations: list, briefs }
}
