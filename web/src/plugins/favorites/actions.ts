// お気に入りに入れる・外す（利用者だけ。AI はお気に入りを read_records で読むだけ）
import { z } from "zod"
import type { ActionContext } from "../../core/def/action"
import { CREATES_NOTHING } from "../../core/def/permission-scope"
import { inBackyard } from "../../core/entries"
import type { Library } from "../../core/folders"
import { inTrash, systemFolderOf } from "../../core/folders-tree"
import { idInText } from "../../core/id-in-text"
import { idRef } from "../../core/id-ref"
import { FAVORITE, type Favorite, favoritesIn } from "./favorite"
import { kit } from "./kit"

// 書庫のエントリを変えない（お気に入りのレコードだけを書く）
const CHANGES_NO_ENTRY = () => ({ books: [], creates: CREATES_NOTHING })

// 文脈 ctx の、readsSubjects に書いたお気に入り
const favoritesOf = (ctx: ActionContext): Favorite[] =>
  favoritesIn({ find: (subject, where) => ctx.find?.(subject, where) ?? [] })

// エントリ entry をお気に入りに入れられない理由（入れられれば undefined）: 書庫のフォルダ（システムフォルダでない）・ブック・バインダ・ページで、
// バックヤードとゴミ箱の外に在る物だけ
export function unfavorableOf(library: Pick<Library, "folders" | "pages">, entry: string): string | undefined {
  return unfavorableIn(library.folders, library.pages[entry] !== undefined, entry)
}

// unfavorableOf を、書庫の木 folders と、entry がページか（isPage）で見る
export function unfavorableIn(folders: Library["folders"], isPage: boolean, entry: string): string | undefined {
  const folder = folders[entry]
  if (folder === undefined && !isPage) return `no entry ${idInText(entry)}`
  if (folder !== undefined) {
    const role = folder.folderRole
    if (role !== "folder" && role !== "book" && role !== "binder") return `${idInText(entry)} cannot be a favorite`
    if (systemFolderOf(folder) !== undefined) return `the system folder ${idInText(entry)} cannot be a favorite`
  }
  if (inBackyard(folders, entry)) return `${idInText(entry)} is in a backyard`
  if (inTrash(folders, entry)) return `${idInText(entry)} is in the trash`
  return undefined
}

export const FAVORITE_ADD = kit.defineAction({
  id: "favorite-add",
  title: "Add to favorites",
  aiDescription: "Add a folder, book, binder or page of the library (entry) to the favorites (only the user).",
  target: "library",
  userOnly: true,
  permissionScope: CHANGES_NO_ENTRY,
  readsSubjects: () => [FAVORITE.id],
  writes: [FAVORITE.id],
  args: z.strictObject({ entry: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const reason = unfavorableOf(library, args.entry)
    if (reason !== undefined) return { declined: reason }
    if (favoritesOf(ctx).some(f => f.entry === args.entry))
      return { declined: `${idInText(args.entry)} is a favorite already` }
    const favorite: Favorite = { id: ctx.newId(), entry: args.entry, addedAt: ctx.now }
    return {
      next: library,
      others: [{ subject: FAVORITE.id, id: favorite.id, record: favorite }],
      result: { favorite: favorite.id },
    }
  },
})

export const FAVORITE_REMOVE = kit.defineAction({
  id: "favorite-remove",
  title: "Remove from favorites",
  aiDescription: "Remove the favorite of a library entry (entry) from the favorites (only the user).",
  target: "library",
  userOnly: true,
  permissionScope: CHANGES_NO_ENTRY,
  readsSubjects: () => [FAVORITE.id],
  writes: [FAVORITE.id],
  args: z.strictObject({ entry: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const favorite = favoritesOf(ctx).find(f => f.entry === args.entry)
    if (!favorite) return { declined: `${idInText(args.entry)} is not a favorite` }
    return { next: library, others: [{ subject: FAVORITE.id, id: favorite.id, record: "removed" }], result: {} }
  },
})
