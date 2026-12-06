// ゴミ箱: 書庫ホームかフォルダの直下のエントリをゴミ箱に入れる entry-trash（入っていたフォルダから外し、ゴミ箱の並びへ入れる。フォルダとブックは中身ごと）、
// 戻す entry-restore（元いたフォルダへ。無ければ、その上のフォルダをたどる）、消す entry-purge と、ゴミ箱を空にする trash-empty（書庫から消す。戻せない）。
// 戻す・消す・空にするのは利用者だけ（userOnly）。ロック中のブック・ロック中のページを持つブックは（フォルダごとでも）、認可ステップ lock が止める
import { z } from "zod"
import type { Declined } from "../../../core/def/action"
import { CREATES_NOTHING, type LibraryTargets } from "../../../core/def/permission-scope"
import { removedEntry } from "../../../core/entries"
import type { Library } from "../../../core/folders"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { isMoveRefusal } from "../utils/placed-entry"
import {
  isNotOverwritten,
  moveDeclined,
  numbered,
  overwriteDeclined,
  overwritten,
  placedOutsideBooks,
  REPLACES_NOTHING,
  restoreTargetOf,
} from "./entries"
import { restoredEntry, trashedEntry, trashRefOf, trashRefsOf } from "./moves"

// ゴミ箱の直下のエントリ ids を書庫から消す（どれかがゴミ箱の直下に無ければ、断り）
function purged(library: Library, ids: readonly string[]): Library | Declined {
  let next = library
  for (const id of ids) {
    if (!trashRefOf(next.folders, id)) return { declined: `${idInText(id)} is not directly in the trash` }
    const done = removedEntry(next, id)
    if (isMoveRefusal(done)) return { declined: `${idInText(id)} is not in any folder` }
    next = done
  }
  return next
}

export const ENTRY_TRASH = kit.defineAction({
  id: "entry-trash",
  aiDescription: `Move an entry of the library (a book, a folder with everything in it, or a page or a binder that is not in a book) to the trash: entry is its id, and it must be directly in the library home or a folder (see read_folder). It leaves the library (list_books and read_folder no longer show it); only the user can bring it back or delete it for good. The annotations on its pages (such as notes and marks) are deleted at once and do not come back with it. Refused for a book that is locked or has a locked page, also inside the folder (denied by ${kit.name("lock")}), and when it, or a book or page it holds, is shown on a screen now (open-on-screen: ask the user in the chat).`,
  title: "Move to trash",
  target: "library",
  // 中身ごと動かすので、中のブックのページを含む全部を変える（ロック中のページを持つブックも止める）
  permissionScope: { entry: "entry", where: "all-pages" },
  args: z.strictObject({ entry: z.string().min(1) }),
  run: (library, args, ctx) => {
    if (!placedOutsideBooks(library.folders, args.entry))
      return {
        declined: `entry: ${idInText(args.entry)} is not directly in the library home or a folder (for a page or a binder in a book or a binder, use entry-remove)`,
      } as Declined
    const next = trashedEntry(library, args.entry, ctx.now)
    if (isMoveRefusal(next))
      return {
        declined:
          next === "in-backyard"
            ? `entry: ${idInText(args.entry)} is in a backyard, which does not put entries in the trash`
            : next === "in-trash"
              ? `entry: ${idInText(args.entry)} is in the trash already`
              : `entry: ${idInText(args.entry)} is not in any folder`,
      } as Declined
    return { next, result: {} }
  },
})

export const ENTRY_RESTORE = kit.defineAction({
  id: "entry-restore",
  aiDescription:
    "Bring an entry back from the trash, to the folder it was in (or the nearest folder above that still exists). Only the user can do this.",
  title: "Restore",
  target: "library",
  userOnly: true,
  // 上書きで消える物も、中身ごと変える物として名乗る（ロック中なら、行う前に分かる）
  permissionScope: (args: { entry: string; replaces?: string }): LibraryTargets => ({
    books: [],
    entries: [args.entry, ...(args.replaces === undefined ? [] : [args.replaces])].map(entry => ({
      entry,
      where: "all-pages",
    })),
    creates: CREATES_NOTHING,
  }),
  // onConflict: 戻す先に同じ名前の物が在るとき、断る（refuse）か、番号を付けた名前で戻す（number）か、在った物を中身ごと消して戻す（replace。ゴミ箱には入らない）。
  // replaces: replace のとき、消えると利用者が確かめた物の id（今 同じ名前で在る物がそれと違えば断る）
  args: z.strictObject({
    entry: idRef(z.string().min(1)),
    onConflict: z.enum(["refuse", "number", "replace"]).default("refuse"),
    replaces: idRef(z.string().min(1)).optional(),
  }),
  run: (library, args, ctx) => {
    const naming = ctx.naming
    const ref = trashRefOf(library.folders, args.entry)
    if (!ref) return { declined: `entry: ${idInText(args.entry)} is not directly in the trash` }
    const into = restoreTargetOf(library.folders, ref.from)
    const back = restoredEntry(library, args.entry, into)
    if (isMoveRefusal(back)) return moveDeclined(back, args.entry, into)
    const next =
      args.onConflict === "number"
        ? numbered(back, ref.kind, args.entry, into, naming)
        : args.onConflict === "replace"
          ? overwritten(back, ref.kind, args.entry, into, args.replaces ?? REPLACES_NOTHING, naming)
          : back
    if (!next) return { declined: `${idInText(args.entry)} has no title to number, or ${idInText(into)} is not there` }
    return isNotOverwritten(next)
      ? overwriteDeclined(next, args.entry, into, args.replaces ?? REPLACES_NOTHING)
      : { next, result: { into } }
  },
})

export const ENTRY_PURGE = kit.defineAction({
  id: "entry-purge",
  history: false, // 戻せない
  aiDescription: "Delete entries in the trash for good, with everything in them. Only the user can do this.",
  title: "Delete",
  target: "library",
  userOnly: true,
  permissionScope: { entries: "entries", where: "all-pages" },
  args: z.strictObject({ entries: z.array(z.string().min(1)).min(1) }),
  run: (library, args) => {
    const next = purged(library, args.entries)
    return "declined" in next ? next : { next, result: {} }
  },
})

export const TRASH_EMPTY = kit.defineAction({
  id: "trash-empty",
  history: false, // 戻せない
  aiDescription: "Delete everything in the trash for good. Only the user can do this.",
  title: "Empty trash",
  target: "library",
  userOnly: true,
  permissionScope: "unknown", // 何を消すかは、行う前の引数からは言えない
  args: z.strictObject({}),
  run: library => {
    const next = purged(
      library,
      trashRefsOf(library.folders).map(r => r.id),
    )
    return "declined" in next ? next : { next, result: {} }
  },
})
