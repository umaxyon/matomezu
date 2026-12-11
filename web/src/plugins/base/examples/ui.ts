// 作例の画面の物: サンプルのフォルダの中身の代わりに出すビュー
import { kit } from "../kit"
import { defineSystemFolderView } from "../library/folder-view"
import { SHEET_LAYERS } from "../print-preview/slots"
import { ExamplesView } from "./ExamplesView"
import { EXAMPLES_FOLDER } from "./examples-folder"

export const EXAMPLES_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("examples-view"),
  folder: EXAMPLES_FOLDER.id,
  opens: [SHEET_LAYERS], // サムネイルと大きく出す作例（ScrapSheet）が、ページの中身のレイヤーを描く
  view: ExamplesView,
})
