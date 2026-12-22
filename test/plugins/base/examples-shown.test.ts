// サンプルの画面の鳥レンジ表示対象: 選んだ行が作例ならその作例、作例のあるタイプならそのタイプ、ほかは開いているフォルダ（サンプルのフォルダ）
import { expect, test } from "bun:test"
import { typeRowId } from "../../../web/src/plugins/base/examples/examples-folder"
import { EXAMPLES_FOLDER_VIEW } from "../../../web/src/plugins/base/examples/ui"
import { NO_PICKED } from "../../../web/src/plugins/base/library/folder-view"
import { CORE_CATALOG } from "../../support"

const opened = { kind: "folder", id: "f1" }

test.each([
  ["何も選んでいない", NO_PICKED, opened],
  [
    "タイプの行",
    typeRowId("@matomezu/flowchart:flowchart"),
    { kind: "page-type", id: "@matomezu/flowchart:flowchart" },
  ],
  ["作例の行", "@matomezu/flowchart:branch", { kind: "example", id: "@matomezu/flowchart:branch" }],
  ["作例の無いタイプの行", typeRowId("@ex/gone:type"), opened],
  ["外したプラグインの作例の行", "@ex/gone:example", opened],
])("%s", (_, picked, shown) => {
  expect(EXAMPLES_FOLDER_VIEW.systemFolderContent?.(picked, { catalog: CORE_CATALOG, opened })).toEqual(shown)
})
