// プラグインごとの問題（設定の追加プラグインの行に出す物）: 書庫を整えて読めない物のフォルダへ移った物を、原因の定義のプラグインごとに数える

import { expect, test } from "bun:test"
import { namingOf } from "../../web/src/core/entries"
import { BROKEN } from "../../web/src/core/folders"
import { NO_SETTINGS } from "../../web/src/core/settings"
import { settleLibrary } from "../../web/src/core/unreadable"
import { pluginProblemsOf } from "../../web/src/engine/library"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { assemble, definePlugin } from "../../web/src/store/plugin"
import { drawingPage } from "../lineup"
import { worldRows } from "../support"

const BOX = "@matomezu/box:shape-nest-box"
const box = (id: string, props: object) => ({ id, item: BOX, x: 0, y: 0, props })

test("読めない物のフォルダの物を、原因の定義のプラグインごとに数える（ページだけか、も）", () => {
  const of = assemble(BUILTIN, BUILTIN_CONTROL_CENTER)
  const catalog = of.catalog.core
  const rows = worldRows(
    [],
    [
      drawingPage("x1", { items: [box("a", { bogus: 1 })] }),
      drawingPage("x2", { items: [box("b", { bogus: 2 })] }),
      { ...drawingPage("x3"), type: "@foo/stamps:board" } as never,
      drawingPage("x4", { items: [box("c", { caption: "c" })] }),
    ],
  )
  let n = 0
  const done = settleLibrary(catalog, rows.pages, rows.folders, {
    naming: namingOf(catalog, NO_SETTINGS),
    now: "2026-11-30T00:00:00.000Z",
    newId: () => `n${++n}`,
  })
  if (done === BROKEN) throw new Error("broken")
  const apply = (now: readonly unknown[], put: Readonly<Record<string, unknown>>, gone: readonly string[]) => {
    const byId = new Map(now.map(r => [(r as { id: string }).id, r]))
    for (const [id, r] of Object.entries(put)) byId.set(id, r)
    for (const id of gone) byId.delete(id)
    return [...byId.values()]
  }
  const pages = apply(rows.pages, done.writes.pages, done.writes.removedPages)
  const folders = apply(rows.folders, done.writes.folders, done.writes.removedFolders)
  expect(done.moved.map(u => u.element.id).sort()).toEqual(["x1", "x2", "x3"])

  const got = JSON.parse(pluginProblemsOf(of, JSON.stringify(pages), JSON.stringify(folders)))
  expect(got.unreadable).toEqual(
    expect.arrayContaining([
      { plugin: "@matomezu/box", count: 2, pages: true },
      { plugin: "@foo/stamps", count: 1, pages: true },
    ]),
  )
  expect(got.unreadable).toHaveLength(2)
  expect(got.warned).toEqual([])
})

test("定義の warning のある追加プラグインは warned に入る", () => {
  const notes = pluginKit("notes", { Note: { en: "Note" } })
  const scribble = notes.defineTool({ id: "scribble", title: "Note", performs: ["notes:nothing" as never] })
  const of = assemble([...BUILTIN, definePlugin(notes.plugin({ tools: [scribble] }))], BUILTIN_CONTROL_CENTER)
  const rows = worldRows([])
  expect(JSON.parse(pluginProblemsOf(of, JSON.stringify(rows.pages), JSON.stringify(rows.folders))).warned).toEqual([
    "notes",
  ])
})
