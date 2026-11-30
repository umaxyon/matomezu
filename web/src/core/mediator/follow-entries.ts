// アクションが変えたブック・ページを、ブック・ページを見るフォローステップに渡す変わり（FollowedEntryChange）にする所
import type { EntryChangeKind, EntryPlace, EntryWatch, FollowedEntryChange } from "../def/follow-step"
import { backyardEntryOf, placeOf, rowsWithin } from "../entries"
import type { Folders, Library, TableChanges } from "../folders"
import { withChanges } from "../folders-changes"
import { bookIdOf, inTrash } from "../folders-tree"
import { sameData } from "../same"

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

// 行う前の書庫 before に変わり changes を当てたときの、ブック・ページの変わり（変わった行と、入れているフォルダかゴミ箱の中かが変わった物と、その中の物）
export function entryChangesOf(before: Library, changes: TableChanges): FollowedEntryChange[] {
  const after = withChanges(before, changes)
  const ids = new Set<string>([...Object.keys(changes.pages), ...Object.keys(changes.folders)])
  // 並びが変わったフォルダの中の物のうち、入れているフォルダが変わった物は、その中の物ごと（ゴミ箱に入れたブックの中のページも）
  for (const id of Object.keys(changes.folders)) {
    const lineups = [before.folders[id]?.lineup ?? [], after.folders[id]?.lineup ?? []]
    for (const ref of lineups.flat()) {
      if (placeOf(before.folders, ref.id)?.holder.id === placeOf(after.folders, ref.id)?.holder.id) continue
      for (const library of [before, after]) {
        const within = rowsWithin(library.folders, ref.id)
        for (const r of [...within.pages, ...within.folders]) ids.add(r)
        if (ref.kind === "page") ids.add(ref.id)
      }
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
      const was = before.pages[id]
      const now = after.pages[id]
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
