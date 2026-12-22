// お気に入りに入れる・外す（利用者だけ。AI はお気に入りを read_records で読むだけ）
import { z } from "zod"
import { type ActionContext, type CoreCatalog, idInText, idRef, type Library, REMOVED } from "../../plugin-api"
import { entryStandingOf, inShownUnderBackyard, NOT_IN_LIBRARY } from "../base"
import { FAVORITE, type Favorite, favoritesIn } from "./favorite"
import { kit } from "./kit"

// 文脈 ctx の、readsSubjects に書いたお気に入り
const favoritesOf = (ctx: ActionContext): Favorite[] =>
  favoritesIn({ find: (subject, where) => ctx.find?.(subject, where) ?? [] })

// エントリ entry をお気に入りに入れられない理由（入れられれば undefined）: 書庫のフォルダ（システムフォルダでない）・ブック・バインダ・ページで、
// ゴミ箱の外に在る物だけ。バックヤードの中の物は、書庫のシステムフォルダの下に映している物（マニュアル・プロジェクト情報）だけ
export function unfavorableOf(catalog: CoreCatalog, folders: Library["folders"], entry: string): string | undefined {
  const standing = entryStandingOf(folders, entry)
  if (standing === NOT_IN_LIBRARY) return `no entry ${idInText(entry)}`
  if (standing.systemFolder) return `the system folder ${idInText(entry)} cannot be a favorite`
  if (standing.inBackyard && !inShownUnderBackyard(catalog, folders, entry))
    return `${idInText(entry)} is in a backyard`
  if (standing.inTrash) return `${idInText(entry)} is in the trash`
  return undefined
}

export const FAVORITE_ADD = kit.defineAction({
  id: "favorite-add",
  title: "Add to favorites",
  aiDescription: "Add a folder, book, binder or page of the library (entry) to the favorites (only the user).",
  target: "library",
  userOnly: true,
  permissionScope: () => ({ books: [], creates: [] }),
  readsSubjects: () => [FAVORITE.id],
  writes: [FAVORITE.id],
  args: z.strictObject({ entry: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const reason = unfavorableOf(ctx.catalog, library.folders, args.entry)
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
  permissionScope: () => ({ books: [], creates: [] }),
  readsSubjects: () => [FAVORITE.id],
  writes: [FAVORITE.id],
  args: z.strictObject({ entry: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const favorite = favoritesOf(ctx).find(f => f.entry === args.entry)
    if (!favorite) return { declined: `${idInText(args.entry)} is not a favorite` }
    return { next: library, others: [{ subject: FAVORITE.id, id: favorite.id, record: REMOVED }], result: {} }
  },
})
