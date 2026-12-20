// 右サイドパネルを開くコマンド（@matomezu/base:right-side-panel-open）: 追加プラグインのコマンドも、run の中から command で呼んで開ける。

import { expect, test } from "bun:test"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { screenOf } from "../../../web/src/core/window"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { RIGHT_SIDE_PANEL_OPEN } from "../../../web/src/plugins/base/right-side-panel"
import { RIGHT_SIDE_PANEL_STATE } from "../../../web/src/plugins/base/right-side-panel/state"
import { pluginKit } from "../../../web/src/store/kit"
import { pluginValueOf } from "../../../web/src/store/plugin-state"
import { createMatomezuInstance } from "../../../web/src/store/store"
import { SAMPLE_BOOKS } from "../../sample-books"
import { sequence, showFirstBook } from "../../support"

const kit = pluginKit("@ex/panel", defineMessages({ open: { en: "Open", ja: "開く" } }))
const OPEN = { widget: "@ex/panel:panel", subject: "s" }

const answers: boolean[] = []
// 追加プラグインのコマンド: 右サイドパネルを開く
const OPEN_PANEL = kit.defineCommand({
  id: "open-panel",
  title: "open",
  when: () => true,
  run: (_ctx, a) => {
    answers.push(a.command(RIGHT_SIDE_PANEL_OPEN.id, OPEN))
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
  return { store, panel: () => pluginValueOf(values(), "s1", RIGHT_SIDE_PANEL_STATE) }
}

test("追加プラグインのコマンドから開ける。開いたブックとページを覚える", () => {
  const { store, panel } = ready()
  expect(store.actions.command("s1", OPEN_PANEL.id as never, undefined as never)).toBe(true)
  expect(answers).toEqual([true])
  expect(panel()).toEqual({ ...OPEN, book: "b1", page: "p1" })
})

test("呼ばれたステージで何も開いていなければ、開かず false", () => {
  const { store, panel } = ready([])
  store.actions.command("s1", OPEN_PANEL.id as never, undefined as never)
  expect(answers).toEqual([false])
  expect(panel()).toBeUndefined()
})

test("カレントでないステージで開くと、そのステージをカレントにする", () => {
  const { store, panel } = ready()
  store.actions.focusStage(store.actions.splitStage("s1"))
  const current = () => screenOf(store.state.getState().window).current
  expect(current()).not.toBe("s1")
  expect(store.actions.command("s1", OPEN_PANEL.id as never, undefined as never)).toBe(true)
  expect(panel()).toEqual({ ...OPEN, book: "b1", page: "p1" })
  expect(current()).toBe("s1")
})
