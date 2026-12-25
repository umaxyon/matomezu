// プラグインごとの問題（設定画面の追加プラグインの行に出す物）: 書庫を整えて読めない物のフォルダへ移った物の、原因の定義のプラグインと、定義の warning のあるプラグイン

import { expect, test } from "bun:test"
import { settleLibraryOf, warnedPluginsOf } from "../../web/src/engine/library"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { assemble, definePlugin } from "../../web/src/store/plugin"
import { NEST_BOX } from "../boxes"
import { drawingPage } from "../lineup"
import { worldRows } from "../support"

const box = (id: string, props: object) => ({ id, item: NEST_BOX, x: 0, y: 0, props })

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
  const byKey = new Map<string, unknown>()
  const keysOf = (kind: string, given: readonly unknown[]) =>
    JSON.stringify(
      given.map((row, i) => {
        byKey.set(`problems-${kind}-${i}`, row)
        return `problems-${kind}-${i}`
      }),
    )
  // 常駐の、行の鍵から本文を引く口（engine/kept-rows.ts）
  const host = globalThis as { matomezuHostRows?: (keys: string) => string }
  host.matomezuHostRows = keys => JSON.stringify((JSON.parse(keys) as string[]).map(k => byKey.get(k)))
  let done: { moved: { id: string }[]; owners: object }
  try {
    done = JSON.parse(
      settleLibraryOf(of, keysOf("page", rows.pages), keysOf("folder", rows.folders), "{}", "2026-11-30T00:00:00.000Z"),
    )
  } finally {
    delete host.matomezuHostRows
  }
  expect(done.moved.map(u => u.id).sort()).toEqual(["x1", "x3"])
  expect(done.owners).toEqual({ x1: ["@matomezu/box"], x3: ["@foo/stamps"] })
})

test("定義の warning のある追加プラグイン", () => {
  const notes = pluginKit("notes", { Note: { en: "Note" } })
  const scribble = notes.defineTool({ id: "scribble", title: "Note", performs: ["notes:nothing" as never] })
  const of = assemble(BUILTIN, [definePlugin(notes.plugin({ tools: [scribble] }))], BUILTIN_CONTROL_CENTER)
  expect(warnedPluginsOf(of.catalog)).toEqual(["notes"])
  expect(warnedPluginsOf(assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER).catalog)).toEqual([])
})
