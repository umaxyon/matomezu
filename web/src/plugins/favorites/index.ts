// お気に入りのプラグイン: 利用者が選んだ書庫のフォルダ・ブック・バインダ・ページ（お気に入り）を、お気に入りのフォルダに入れた順に並べる。
// 行は実のエントリを指す映す行（base の shownRows の entry）で、名前・絵・開き方・薄くするかは base がその物から出す。AI はお気に入りを read_records で読むだけ
import { z } from "zod"
import { placeOf } from "../../core/entries"
import type { Folders } from "../../core/folders"
import { defineBuiltin } from "../../plugin-api/builtin"
import { NO_ROW_TITLE } from "../base"
import { FAVORITE_ADD, FAVORITE_REMOVE, unfavorableIn } from "./actions"
import { FAVORITE, favoritesIn } from "./favorite"
import { kit } from "./kit"

const ROW_REMOVE_ID = "favorite-row-remove"

// お気に入りのフォルダ: 書庫ホームのシステムフォルダ。中には物を置かず、書庫のツリーと書庫の検索では、その下にお気に入りを入れた順に並べる（Delete で外す）
export const FAVORITES_FOLDER = kit.defineSystemFolder({
  id: "favorites",
  title: "Favorites",
  holdsNothing: true,
  aiDescription: `The favorites folder: the user's screen shows in it the user's favorites. Read them with read_records (kind ${FAVORITE.id}).`,
  shownRows: {
    reads: FAVORITE.id,
    rowsOf: ({ read }) => favoritesIn(read).map(f => ({ id: f.id, title: NO_ROW_TITLE, entry: f.entry })),
    remove: kit.name(ROW_REMOVE_ID),
  },
})

const rowArgs = z.strictObject({ record: z.string().min(1) })

// お気に入りのフォルダの行（お気に入りのレコードの id）を、お気に入りから外す
export const FAVORITE_ROW_REMOVE = kit.defineScreenCommand({
  id: ROW_REMOVE_ID,
  title: "Remove from favorites",
  readsSubjects: () => [FAVORITE.id],
  performs: [FAVORITE_REMOVE.id],
  run: (ctx, a, args: z.infer<typeof rowArgs>) => {
    const entry = entryOfRecord(ctx.read, args)
    if (entry !== undefined) a.perform(FAVORITE_REMOVE.id, { entry })
  },
  when: () => true,
  accepts: (ctx, args) => entryOfRecord(ctx.read, args) !== undefined,
})

// 右クリックのメニューが名指す物（書庫の行の entry・ページの page・バインダの binder）
type Named = { entry: string } | { page: string } | { binder: string }
const namedOf = (named: unknown): string | undefined => {
  if (typeof named !== "object" || named === null) return undefined
  const n = named as Record<string, unknown>
  const id = n.entry ?? n.page ?? n.binder
  return typeof id === "string" ? id : undefined
}
const isFavorite = (read: Parameters<typeof favoritesIn>[0], entry: string): boolean =>
  favoritesIn(read).some(f => f.entry === entry)
const favorable = (folders: Folders, entry: string): boolean =>
  unfavorableIn(folders, placeOf(folders, entry)?.ref.kind === "page", entry) === undefined

// お気に入りに入れる: 右クリックのメニューで名指した物を、お気に入りに入れる（入れられて、まだ入っていない物だけ）
export const FAVORITE_ADD_OF = kit.defineScreenCommand({
  id: "favorite-add-of",
  title: "Add to favorites",
  readsSubjects: () => [FAVORITE.id],
  performs: [FAVORITE_ADD.id],
  run: (_ctx, a, named: Named | undefined) => {
    const entry = namedOf(named)
    if (entry !== undefined) a.perform(FAVORITE_ADD.id, { entry })
  },
  when: () => true,
  accepts: (ctx, named) => {
    const entry = namedOf(named)
    return entry !== undefined && favorable(ctx.folders, entry) && !isFavorite(ctx.read, entry)
  },
})

// お気に入りから外す: 右クリックのメニューで名指した物を、お気に入りから外す（入っている物だけ）
export const FAVORITE_REMOVE_OF = kit.defineScreenCommand({
  id: "favorite-remove-of",
  title: "Remove from favorites",
  readsSubjects: () => [FAVORITE.id],
  performs: [FAVORITE_REMOVE.id],
  run: (_ctx, a, named: Named | undefined) => {
    const entry = namedOf(named)
    if (entry !== undefined) a.perform(FAVORITE_REMOVE.id, { entry })
  },
  when: () => true,
  accepts: (ctx, named) => {
    const entry = namedOf(named)
    return entry !== undefined && isFavorite(ctx.read, entry)
  },
})

// 引数 args が名指すお気に入りの、指す物の id（名指さない・無ければ undefined）
function entryOfRecord(read: { record(subject: string, id: string): unknown }, args: unknown): string | undefined {
  const parsed = rowArgs.safeParse(args)
  if (!parsed.success) return undefined
  const favorite = FAVORITE.record.safeParse(read.record(FAVORITE.id, parsed.data.record))
  return favorite.success ? favorite.data.entry : undefined
}

export const FAVORITES_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Favorites",
    description: "Favorites of the library",
    subjects: [FAVORITE],
    actions: [FAVORITE_ADD, FAVORITE_REMOVE],
    systemFolders: [FAVORITES_FOLDER],
    commands: [FAVORITE_ROW_REMOVE, FAVORITE_ADD_OF, FAVORITE_REMOVE_OF],
  }),
)

declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/favorites:favorite": typeof FAVORITE
  }
  interface ActionTable {
    "@matomezu/favorites:favorite-add": typeof FAVORITE_ADD
    "@matomezu/favorites:favorite-remove": typeof FAVORITE_REMOVE
  }
  interface SystemFolderTable {
    "@matomezu/favorites:favorites": typeof FAVORITES_FOLDER
  }
  interface CommandTable {
    "@matomezu/favorites:favorite-row-remove": typeof FAVORITE_ROW_REMOVE
    "@matomezu/favorites:favorite-add-of": typeof FAVORITE_ADD_OF
    "@matomezu/favorites:favorite-remove-of": typeof FAVORITE_REMOVE_OF
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
