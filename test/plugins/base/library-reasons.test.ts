// 読めない訳: 番号と無いタイプと原因の定義のプラグインと入れた追加プラグイン・有効の設定から、形・決まり・持ち主が分からない・無効・動いていない・入っていないのどれかを決め、プラグインごとの帯にまとめる
import { expect, test } from "bun:test"
import { NO_TYPE } from "../../../web/src/plugins/base/library/library-rows"
import { pluginGuidesOf, reasonOf } from "../../../web/src/plugins/base/library/reasons"

const INSTALLED = { added: ["@ex/stamps"], dropped: ["@ex/broken"] }

test("形が合わない・決まりに合わない（原因の定義のプラグインを持つ）・持ち主が分からない・入れてあるが無効・入れてあり有効だが動いていない（立つときに外した物も）・入っていないを分ける", () => {
  expect(reasonOf("W005", NO_TYPE, [], INSTALLED, [])).toEqual({ word: "shape", owners: [] })
  expect(reasonOf("W028", NO_TYPE, ["@ex/line", "@ex/box"], INSTALLED, [])).toEqual({
    word: "shape",
    owners: ["@ex/line", "@ex/box"],
  })
  expect(reasonOf("W006", NO_TYPE, [], INSTALLED, [])).toEqual({ word: "rules", owners: [] })
  expect(reasonOf("W029", NO_TYPE, ["@ex/stamps"], INSTALLED, [])).toEqual({ word: "rules", owners: ["@ex/stamps"] })
  // タイプが無い訳は、常駐の持ち主（利用者が無効にした物を除く）でなく、タイプから決める
  expect(reasonOf("W027", "@ex/stamps:stamp", ["@ex/other"], INSTALLED, [])).toEqual({
    word: "disabled",
    plugin: "@ex/stamps",
  })
  expect(reasonOf("W027", NO_TYPE, [], INSTALLED, [])).toEqual({ word: "unowned" })
  expect(reasonOf("W027", "@ex/stamps:stamp", [], INSTALLED, [])).toEqual({ word: "disabled", plugin: "@ex/stamps" })
  expect(reasonOf("W027", "@ex/stamps:stamp", [], INSTALLED, ["@ex/stamps"])).toEqual({
    word: "stopped",
    plugin: "@ex/stamps",
  })
  expect(reasonOf("W027", "@ex/broken:sheet", [], INSTALLED, [])).toEqual({ word: "stopped", plugin: "@ex/broken" })
  expect(reasonOf("W027", "@foo/board:card", [], INSTALLED, [])).toEqual({ word: "absent", plugin: "@foo/board" })
})

test("帯はプラグインごとに件数を足し、無効・動いていない・入っていないの順、同じ訳では件数の多い順。プラグインの分からない訳は出さない", () => {
  const guides = pluginGuidesOf([
    { reason: { word: "absent", plugin: "@foo/a" }, count: 1 },
    { reason: { word: "shape", owners: ["@ex/d"] }, count: 5 },
    { reason: { word: "absent", plugin: "@foo/b" }, count: 2 },
    { reason: { word: "stopped", plugin: "@ex/s" }, count: 1 },
    { reason: { word: "unowned" }, count: 3 },
    { reason: { word: "disabled", plugin: "@ex/d" }, count: 1 },
    { reason: { word: "absent", plugin: "@foo/a" }, count: 2 },
  ])
  expect(guides).toEqual([
    { word: "disabled", plugin: "@ex/d", count: 1 },
    { word: "stopped", plugin: "@ex/s", count: 1 },
    { word: "absent", plugin: "@foo/a", count: 3 },
    { word: "absent", plugin: "@foo/b", count: 2 },
  ])
})
