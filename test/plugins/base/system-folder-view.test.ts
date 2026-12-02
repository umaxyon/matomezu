// システムフォルダの中身の代わりに出すビュー（folder-view.tsx）: 名乗れるのは、物を置かせない印（holdsNothing）のあるシステムフォルダだけ（違えば E141）
import { expect, test } from "bun:test"
import { BUILTIN } from "../../../web/src/plugins"
import { defineSystemFolderView, SYSTEM_FOLDER_VIEW_CHECK } from "../../../web/src/plugins/base/library/folder-view"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { assembleUi } from "../../../web/src/ui/plugin"

test("ビルトインのビューは、物を置かせない印のあるシステムフォルダだけを名乗る", () => {
  expect(SYSTEM_FOLDER_VIEW_CHECK(BUILTIN, assembleUi(BUILTIN_UI)).map(p => p.code)).toEqual([])
})

test("物を置かせない印の無いシステムフォルダ（ドキュメント）を名乗るビューは E141", () => {
  const ui = assembleUi(BUILTIN_UI)
  const bad = defineSystemFolderView({ id: "t:docs-view", folder: "@matomezu/base:documents", view: () => null })
  const widgets = new Map([...ui.widgets, [bad.id, bad]])
  expect(SYSTEM_FOLDER_VIEW_CHECK(BUILTIN, { ...ui, widgets }).map(p => [p.code, p.params])).toEqual([
    ["E141", { id: "t:docs-view", folder: "@matomezu/base:documents" }],
  ])
})
