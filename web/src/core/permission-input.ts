// 認可ステップに渡す物のうち、ブックのバックヤードの印と workKey: アクションを行う文脈（ctx）が持つ書庫のフォルダから引く（画面の問いで文脈に無ければ、無い）。
// レコードの読み口は、メディエーター（mediator/permission.ts の inputFor）が渡す
import { backyardEntryOf } from "./entries"
import type { BackyardEntry, Folders } from "./folders"

// アクションの文脈に、行う前の書庫のフォルダを持たせる鍵（run を書くプラグインには見せない。core の中だけで引く）
export const FOLDERS: unique symbol = Symbol("library folders")
export type WithFolders = { [FOLDERS]?: Folders }
export const foldersIn = (ctx: object): Folders | undefined => (ctx as WithFolders)[FOLDERS]

// 文脈 ctx の書庫で、ブック book がバックヤードに直に在るときの印と workKey
export const backyardEntryIn = (ctx: object, book: string): BackyardEntry | undefined => {
  const folders = foldersIn(ctx)
  return folders ? backyardEntryOf(folders, book) : undefined
}
