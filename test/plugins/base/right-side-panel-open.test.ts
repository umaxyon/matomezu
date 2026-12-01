// 右サイドパネルを開くコマンド（@matomezu/base:right-side-panel-open）: 追加プラグインのコマンドも、run の中から command で呼んで開ける。

import { expect, test } from "bun:test"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { RIGHT_SIDE_PANEL_OPEN } from "../../../web/src/plugins/base/right-side-panel"
import {
  RIGHT_SIDE_PANEL_RESTORE_STATE,
  RIGHT_SIDE_PANEL_STATE,
} from "../../../web/src/plugins/base/right-side-panel/state"
import { pluginKit } from "../../../web/src/store/kit"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { createMatomezuInstance } from "../../../web/src/store/store"
import { SAMPLE_BOOKS } from "../../sample-books"
import { sequence, showFirstBook } from "../../support"

const kit = pluginKit("@ex/panel", defineMessages({ open: { en: "Open", ja: "開く" } }))
const OPEN = { widget: "@ex/panel:panel", subject: "s", anchors: ["a1"], current: "a1" }

const answers: boolean[] = []
// 追加プラグインのコマンド: 右サイドパネルを開く（restore は引数のまま渡す）
const OPEN_PANEL = kit.defineCommand({
  id: "open-panel",
  title: "open",
  when: () => true,
  run: (_ctx, a, restore: "back" | "none") => {
    answers.push(a.command(RIGHT_SIDE_PANEL_OPEN.id, { ...OPEN, restore }))
  },
})
// books が空なら、ステージは何も開かない
function ready(books = SAMPLE_BOOKS) {
  answers.length = 0
  const store = createMatomezuInstance({
    plugins: BUILTIN,
    added: [kit.plugin({ commands: [OPEN_PANEL] })],
    controlCenter: BUILTIN_CONTROL_CENTER,
    books,
    lang: "ja",
    newId: sequence(),
  })
  showFirstBook(store)
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  const values = () => store.state.getState().pluginValues
  return {
    store,
    panel: () => pluginValueOf(values(), "s1", RIGHT_SIDE_PANEL_STATE),
    restore: () => pluginValueOf(values(), "s1", RIGHT_SIDE_PANEL_RESTORE_STATE),
  }
}

test("追加プラグインのコマンドから開ける。開いたブックとページを覚え、閉じたら戻す見え方も覚える", () => {
  const { store, panel, restore } = ready()
  expect(store.actions.command("s1", OPEN_PANEL.id as never, "back" as never)).toBe(true)
  expect(answers).toEqual([true])
  expect(panel()).toEqual({ ...OPEN, book: "b1", page: "p1" })
  expect(restore()).toMatchObject({ before: { book: "b1", page: "p1" }, moved: false })
})

test("restore が none なら、閉じたときに戻す見え方を覚えない", () => {
  const { store, panel, restore } = ready()
  store.actions.command("s1", OPEN_PANEL.id as never, "none" as never)
  expect(panel()).toMatchObject(OPEN)
  expect(restore()).toBeUndefined()
})

test("呼ばれたステージで何も開いていなければ、開かず false", () => {
  const { store, panel } = ready([])
  store.actions.command("s1", OPEN_PANEL.id as never, "back" as never)
  expect(answers).toEqual([false])
  expect(panel()).toBeUndefined()
})
