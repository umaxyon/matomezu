// 作例の画面の物: サンプルのフォルダの中身の代わりに出すビュー
import { SHOWN_KINDS } from "../../../core/annotation"
import { kit } from "../kit"
import { defineSystemFolderView } from "../library/folder-view"
import { SHEET_LAYERS } from "../print-preview/slots"
import { ExamplesView } from "./ExamplesView"
import { examplesOf } from "./examples"
import { ALL_EXAMPLES, EXAMPLES_FOLDER, pickedExamplesOf } from "./examples-folder"

export const EXAMPLES_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("examples-view"),
  folder: EXAMPLES_FOLDER.id,
  opens: [SHEET_LAYERS], // サムネイルと大きく出す作例（ScrapSheet）が、ページの中身のレイヤーを描く
  // 選んだ作例かタイプ（全部を並べているなら、サンプルのフォルダ）
  content: (picked, { catalog, opened }) => {
    const shown = pickedExamplesOf(examplesOf(catalog), picked)
    if (shown === ALL_EXAMPLES) return opened
    return "example" in shown
      ? { kind: SHOWN_KINDS.example, id: shown.example.def.id }
      : { kind: SHOWN_KINDS.pageType, id: shown.type }
  },
  view: ExamplesView,
})
