// アクションが変えたブック・ページを、ブック・ページを見るフォローステップに渡す変わり（FollowedEntryChange）にする所
import type { CoreCatalog } from "../core-catalog"
import type { EntryChangeKind, EntryPlace, EntryWatch, FollowedEntryChange } from "../def/follow-step"
import { backyardEntryOf, placeOf, rowsWithin } from "../entries"
import type { Folders, Library, TableChanges } from "../folders"
import { bookIdOf, inTrash } from "../folders-tree"
import { sameData } from "../same"
import type { AnyPage } from "../schema/book"

// 書庫 folders の中の、ブックかページ id の置き場（どこにも入っていなければ undefined）
function placeIn(folders: Folders, id: string, entry: "book" | "page"): EntryPlace | undefined {
  const holder = placeOf(folders, id)?.holder
  if (!holder) return undefined
  const book = entry === "page" ? bookIdOf(folders, id) : undefined
  const backyard = backyardEntryOf(folders, book ?? id)?.backyard
  return {
    folder: holder.id,
    ...(book !== undefined ? { book } : {}),
    ...(backyard !== undefined ? { backyard } : {}),
    inTrash: inTrash(folders, id),
  }
}

// 行う前の書庫 before から、変わり changes を当てた書庫 after になったときの、ブック・ページの変わり
// （変わった行と、入れているフォルダが変わった物と、その中の物。ゴミ箱に入れたブックの中のページも）。
// 台帳 catalog にブック・ページを見るフォローステップが無ければ、空
export function entryChangesOf(
  catalog: Pick<CoreCatalog, "entryFollowSteps">,
  before: Library,
  after: Library,
  changes: TableChanges,
): FollowedEntryChange[] {
  if (catalog.entryFollowSteps.length === 0) return []
  const ids = new Set<string>([...Object.keys(changes.pages), ...Object.keys(changes.folders)])
  // 並びが変わったフォルダごとに、前と後の並びの差（入った物・出た物）が、入れているフォルダの変わった物（同じ並びの中の並べ替えは入らない）
  for (const id of Object.keys(changes.folders)) {
    const was = new Set((before.folders[id]?.lineup ?? []).map(r => r.id))
    const now = new Set((after.folders[id]?.lineup ?? []).map(r => r.id))
    const moved = [...[...was].filter(e => !now.has(e)), ...[...now].filter(e => !was.has(e))]
    for (const entry of moved)
      for (const library of [before, after]) {
        if (entry in library.pages) ids.add(entry)
        if (!(entry in library.folders)) continue
        const within = rowsWithin(library.folders, entry)
        for (const r of [...within.pages, ...within.folders]) ids.add(r)
      }
  }
  const kindsOf = (
    was: { title: string } | undefined,
    now: { title: string } | undefined,
    placeBefore: EntryPlace | "none",
    placeAfter: EntryPlace | "removed",
  ): EntryChangeKind[] => {
    if (!was) return ["made"]
    if (!now) return ["removed"]
    const kinds: EntryChangeKind[] = []
    if (was.title !== now.title) kinds.push("title")
    if (was !== now && !sameData({ ...was, title: "" }, { ...now, title: "" })) kinds.push("content")
    if (!sameData(placeBefore, placeAfter)) kinds.push("place")
    return kinds
  }
  return [...ids].flatMap((id): FollowedEntryChange[] => {
    if (id in before.pages || id in after.pages) {
      // 変えうるページは、アクションを行う前に中身を持っている（perform-world.ts の unheldFor）
      const was = before.pages[id] as AnyPage | undefined
      const now = after.pages[id] as AnyPage | undefined
      const placeBefore = was ? (placeIn(before.folders, id, "page") ?? "none") : "none"
      const placeAfter = now ? (placeIn(after.folders, id, "page") ?? "removed") : "removed"
      const kinds = kindsOf(was, now, placeBefore, placeAfter)
      return kinds.length === 0
        ? []
        : [{ entry: "page", id, kinds, before: was ?? "none", after: now ?? "removed", placeBefore, placeAfter }]
    }
    const w = before.folders[id]
    const n = after.folders[id]
    const was = w?.folderRole === "book" ? w : undefined
    const now = n?.folderRole === "book" ? n : undefined
    if (!was && !now) return []
    const placeBefore = was ? (placeIn(before.folders, id, "book") ?? "none") : "none"
    const placeAfter = now ? (placeIn(after.folders, id, "book") ?? "removed") : "removed"
    const kinds = kindsOf(was, now, placeBefore, placeAfter)
    return kinds.length === 0
      ? []
      : [{ entry: "book", id, kinds, before: was ?? "none", after: now ?? "removed", placeBefore, placeAfter }]
  })
}

// ブック・ページを見る形 watch に、変わり change が当たるか（前か後のどちらかが当たれば当たる）
export function entryWatched(watch: EntryWatch, change: FollowedEntryChange): boolean {
  if ("booksIn" in watch)
    return [change.placeBefore, change.placeAfter].some(p => typeof p === "object" && p.backyard === watch.booksIn)
  return (
    change.entry === "page" &&
    [change.before, change.after].some(r => typeof r === "object" && r.type === watch.pagesOfType)
  )
}
