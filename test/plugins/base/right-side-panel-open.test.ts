// 右サイドパネルを開くコマンド（@matomezu/base:right-side-panel-open）: 追加プラグインのコマンドも、run の中から command で呼んで開ける。
// run の中から呼んだコマンドは、外のコマンドの 1 回の中として行う（画面の履歴の段を分けない）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../web/src/core/book"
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
const BOX = "@matomezu/box:shape-nest-box"
const PLACE = "@matomezu/paper:item-place"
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
// 箱を置き、もう 1 つ置くコマンドを run の中から呼ぶ
const PLACE_ONE = kit.defineCommand({
  id: "place-one",
  title: "open",
  when: () => true,
  performs: [PLACE],
  permissionScope: "opened-page",
  run: (_ctx, a, x: number) => {
    a.perform(PLACE, { item: BOX, at: { x, y: 40 } }, { page: "p1" })
  },
})
const PLACE_TWO = kit.defineCommand({
  id: "place-two",
  title: "open",
  when: () => true,
  performs: [PLACE],
  permissionScope: "opened-page",
  run: (_ctx, a) => {
    a.perform(PLACE, { item: BOX, at: { x: 40, y: 40 } }, { page: "p1" })
    a.command(PLACE_ONE.id as never, 300 as never)
  },
})

// books が空なら、ステージは何も開かない
function ready(books = SAMPLE_BOOKS) {
  answers.length = 0
  const store = createMatomezuInstance({
    plugins: [...BUILTIN, kit.plugin({ commands: [OPEN_PANEL, PLACE_ONE, PLACE_TWO] })],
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

test("run の中から呼んだコマンドが行ったアクションは、外のコマンドと同じ画面の履歴の段に入る", () => {
  const { store } = ready()
  expect(store.actions.command("s1", PLACE_TWO.id as never, undefined as never)).toBe(true)
  const items = () => pagesOf(store.state.getState().books.b1!)[0]?.items ?? []
  const placed = items().length
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  expect(items().length).toBe(placed - 2)
})
