// プラグインごとの問題（設定画面の追加プラグインの行に出す物）: 書庫を整えて読めない物のフォルダへ移った物の、原因の定義のプラグインと、定義の warning のあるプラグイン

import { expect, test } from "bun:test"
import { settleLibraryOf, warnedPluginsOf } from "../../web/src/engine/library"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { assemble, definePlugin } from "../../web/src/store/plugin"
import { drawingPage } from "../lineup"
import { worldRows } from "../support"

const BOX = "@matomezu/box:shape-nest-box"
const box = (id: string, props: object) => ({ id, item: BOX, x: 0, y: 0, props })

test("書庫を整えると、読めない物のフォルダの直下の物ごとに、原因の定義のプラグインを添える", () => {
  const of = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
  const rows = worldRows(
    [],
    [
      drawingPage("x1", { items: [box("a", { bogus: 1 })] }),
      { ...drawingPage("x3"), type: "@foo/stamps:board" } as never,
      drawingPage("x4", { items: [{ ...box("c", {}), blocks: [{ id: "c-b0", text: "c" }] }] }),
    ],
  )
  const done = JSON.parse(
    settleLibraryOf(of, JSON.stringify(rows.pages), JSON.stringify(rows.folders), "{}", "2026-11-30T00:00:00.000Z"),
  )
  expect(done.moved.map((u: { id: string }) => u.id).sort()).toEqual(["x1", "x3"])
  expect(done.owners).toEqual({ x1: ["@matomezu/box"], x3: ["@foo/stamps"] })
})

test("定義の warning のある追加プラグイン", () => {
  const notes = pluginKit("notes", { Note: { en: "Note" } })
  const scribble = notes.defineTool({ id: "scribble", title: "Note", performs: ["notes:nothing" as never] })
  const of = assemble(BUILTIN, [definePlugin(notes.plugin({ tools: [scribble] }))], BUILTIN_CONTROL_CENTER)
  expect(warnedPluginsOf(of.catalog)).toEqual(["notes"])
  expect(warnedPluginsOf(assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER).catalog)).toEqual([])
})
