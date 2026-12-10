// お気に入り 1 つ: 利用者が選んだ書庫のフォルダ・ブック・バインダ・ページ entry を指すレコード。入れた時点 addedAt の順にお気に入りのフォルダに並ぶ。
// 指す物に結び（boundEntry）、指す物が完全に消えると core が同じ書き込みで消す（ゴミ箱・読めない物のフォルダへ動くだけなら残る）
import { z } from "zod"
import { idInText } from "../../core/id-in-text"
import type { RecordReader } from "../../plugin-api"
import { kit } from "./kit"

const FavoriteSchema = z.strictObject({
  id: z.string().min(1),
  entry: z.string().min(1), // 指す書庫のエントリ（フォルダ・ブック・バインダ・ページ）の id
  addedAt: z.string(), // 入れた時点（ctx.now）
})
export type Favorite = z.output<typeof FavoriteSchema>

export const FAVORITE = kit.defineSubject({
  id: "favorite",
  title: "Favorite",
  aiDescription:
    "A favorite of the user: a folder, book, binder or page of the library (entry: its id) the user keeps at hand in the favorites folder, in the order added. Only the user adds and removes favorites.",
  record: FavoriteSchema,
  keys: {
    entry: { type: "text", of: f => f.entry },
    addedAt: { type: "text", of: f => f.addedAt },
  },
  boundEntry: "entry",
  aiList: { order: { key: "addedAt", dir: "asc" }, limit: 100 },
  aiBrief: f => idInText(f.entry),
})

// 読み口 read のお気に入り（定義に合う物だけ）を、入れた順に（同じ時点なら id の順）
export const favoritesIn = (read: Pick<RecordReader, "find">): Favorite[] =>
  read
    .find(FAVORITE.id, [])
    .flatMap(r => {
      const p = FAVORITE.record.safeParse(r)
      return p.success ? [p.data] : []
    })
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || a.id.localeCompare(b.id))
