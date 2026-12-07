// システムフォルダ: base のドキュメントとワークルームと、物を置かせないシステムフォルダの印（定義の拡張ポイント holdsNothing）と、それを守る認可ステップ。
// 足りない行を足し、名前の当たる物に番号を付けるのは、core の読む関数（core/library-settle.ts の settleLibrary）

import type { CoreCatalog } from "../../../core/core-catalog"
import type { PlaceFolder } from "../../../core/def/permission"
import type { Folders } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { kit } from "../kit"

// 物を置かせない印（定義オブジェクトの拡張ポイントに書き足す）。true を書いたシステムフォルダとその下には、利用者も AI も物を入れない・作らない（HOLDS_NOTHING が止める）。
// フォルダの中身の代わりに出すビュー（スロット @matomezu/base:system-folder-view。folder-view.tsx）を名乗れるのは、この印のあるシステムフォルダだけ（中に物が在っても見えないため）
declare module "../../../core/catalog" {
  interface SystemFolderExtras {
    holdsNothing?: true
  }
}

export const DOCUMENTS = kit.defineSystemFolder({
  id: "documents",
  title: "Documents",
  aiDescription: "The documents folder: a folder that is always at the top of the library home.",
})

// AI の read_folder が、呼んだ AI 自身の作業机を指すのに受ける名前（作業机はデータに無い物なので、フォルダの id でない。常駐の ai_folder.go の myWorkdeskFolder と同じ）
export const MY_WORKDESK = "my-workdesk"

// ワークルーム: 中には何も置かない
export const WORKROOMS = kit.defineSystemFolder({
  id: "workrooms",
  title: "Workrooms",
  holdsNothing: true,
  aiDescription: `The workrooms folder. Read your workdesk with read_folder with folder "${MY_WORKDESK}", and add pages to your worker book with worker-page-add.`,
})

// システムフォルダの印 mark が、物を置かせない印を書いた定義か
export const holdsNothing = (catalog: CoreCatalog, mark: string | undefined): boolean =>
  mark !== undefined && catalog.systemFolders.get(mark)?.holdsNothing === true

// 書庫のフォルダの列 over（近い順）の、どれかが物を置かせないシステムフォルダか
const underHoldsNothing = (catalog: CoreCatalog, over: readonly PlaceFolder[] | "none"): boolean =>
  over !== "none" && over.some(f => holdsNothing(catalog, systemFolderOf(f)))

// 物を置かせないシステムフォルダの中: そのフォルダとその下には、利用者も AI も物を入れない・作らない
export const HOLDS_NOTHING = kit.definePermission({
  id: "holds-nothing",
  title: "Nothing goes in this system folder",
  aiDescription: "nothing can be put in or made in this system folder (such as the workrooms folder)",
  denies: (q, { catalog }) => q.kind === "place" && underHoldsNothing(catalog, q.into),
  keeps: (c, { catalog }) => c.kind !== "place" || !underHoldsNothing(catalog, c.after),
})

// 印 mark のシステムフォルダの id（書庫の表に無ければ undefined）
export const systemFolderIdOf = (folders: Folders, mark: string): string | undefined =>
  Object.values(folders).find(f => systemFolderOf(f) === mark)?.id
