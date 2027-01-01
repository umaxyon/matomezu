// 設定画面の追加プラグインの行に出す問題: 常駐が組んだ持ち主で、手元の読めない物のフォルダの物を数える

import { expect, test } from "bun:test"
import type { UnreadableItem } from "../../../web/src/core/folders-unreadable"
import { droppedRowsOf, problemsOf, rowProblemsOf } from "../../../web/src/plugins/base/settings/enabled-plugins"
import type { PluginProblems } from "../../../web/src/store/host-state"

const item = (id: string, kind: string): UnreadableItem =>
  ({ id, row: {}, ref: { entry: { kind, id }, code: "W027" } }) as unknown as UnreadableItem

const PROBLEMS: PluginProblems = {
  dropped: [
    { id: "@foo/stamps", folder: "stamps-old" },
    { folder: "broken", uninstall: "broken" },
    { id: "@foo/gone", folder: "gone" },
  ],
  owners: { p1: ["@foo/stamps"], p2: ["@foo/stamps", "@foo/art"], b1: ["@foo/art"], purged: ["@foo/stamps"] },
  warned: ["@foo/art"],
}

test("手元の読めない物のフォルダにある物だけ数え、全部がページかも分かる", () => {
  const here = [item("p1", "page"), item("p2", "page"), item("b1", "binder")]
  expect(rowProblemsOf("@foo/stamps", PROBLEMS, here, [])).toEqual({
    unreadable: { count: 2, pages: true },
    warned: false,
    unmet: [],
    failed: null,
  })
  expect(rowProblemsOf("@foo/art", PROBLEMS, here, [])).toEqual({
    unreadable: { count: 2, pages: false },
    warned: true,
    unmet: [],
    failed: null,
  })
  expect(rowProblemsOf("@foo/none", PROBLEMS, here, ["@foo/none"])).toEqual({
    unreadable: null,
    warned: true,
    unmet: [],
    failed: null,
  })
  expect(rowProblemsOf("@foo/stamps", undefined, here, [])).toEqual({
    unreadable: null,
    warned: false,
    unmet: [],
    failed: null,
  })
})

test("足りない依存先は、常駐が組んだ訳をそのまま行に渡す", () => {
  const unmet = [{ kind: "off" as const, dependency: "@foo/parts" }]
  expect(rowProblemsOf("@foo/lane", { ...PROBLEMS, unmet: { "@foo/lane": unmet } }, [], []).unmet).toEqual(unmet)
})

test("外した行: 同じ id の行が動いていればフォルダの名前を添え、数はそちらの行に出す。保管庫フォルダに入れた物はアンインストールに渡す id を持つ", () => {
  expect(droppedRowsOf(PROBLEMS, ["@foo/stamps"])).toEqual([
    { name: "@foo/stamps", folder: "stamps-old", counted: null, uninstall: null },
    { name: "broken", folder: null, counted: null, uninstall: "broken" },
    { name: "@foo/gone", folder: null, counted: "@foo/gone", uninstall: null },
  ])
})

test("有効にしたのに組めなかった物は、常駐が組んだ訳がある物だけ行に出す", () => {
  const problems: PluginProblems = { ...PROBLEMS, failed: { "@foo/art": "E326 ..." } }
  expect(rowProblemsOf("@foo/art", problems, [], []).failed).toBe("other")
  expect(rowProblemsOf("@foo/stamps", problems, [], []).failed).toBe(null)
})

test("組めずに無効に戻された物は、無効の行にもそう出す（ほかの常駐の問題は、有効の行にだけ出す）", () => {
  const problems: PluginProblems = { ...PROBLEMS, failed: { "@foo/art": "E204 ..." } }
  const from = { stopped: new Set<string>(), enabled: [], problems, unreadable: [], own: [] }
  const t = (key: string) => key
  expect(problemsOf("@foo/art", from, id => id, t)).toEqual([
    { text: "⚠ It could not be turned on. Tell its maker. Ask the AI for the reason" },
  ])
  expect(problemsOf("@foo/stamps", { ...from, unreadable: [item("p1", "page")] }, id => id, t)).toEqual([])
})

test("計算が終わらずに無効に戻された物は、終わらなかった計算を行に出す", () => {
  const problems: PluginProblems = {
    ...PROBLEMS,
    failed: { "@foo/art": "stopped", "@foo/lane": "stopped" },
    timedOut: { "@foo/art": "assembly", "@foo/lane": "data" },
  }
  const from = { stopped: new Set<string>(), enabled: [], problems, unreadable: [], own: [] }
  const lineOf = (id: string) =>
    problemsOf(
      id,
      from,
      x => x,
      key => key,
    ).map(p => p.text)
  expect(lineOf("@foo/art")).toEqual(["⚠ Turned off because it did not finish loading. Tell its maker"])
  expect(lineOf("@foo/lane")).toEqual([
    "⚠ Turned off because checking your data with it did not finish. Tell its maker",
  ])
})
