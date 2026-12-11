// コマンドの run の中から command で呼んだコマンドは、外のコマンドの 1 回の中として行う:
// 行ったアクションは外のコマンドと同じ画面の履歴の段に入り、プラグイン状態は外が書いた値を読み、外が後から書けばその上に重ねる

import { expect, test } from "bun:test"
import { pagesOf } from "../../web/src/core/book"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { pluginKit } from "../../web/src/store/kit"
import { pluginValueOf } from "../../web/src/store/plugin-state"
import { createMatomezuInstance } from "../../web/src/store/store"
import { NEST_BOX } from "../boxes"
import { SAMPLE_BOOKS } from "../sample-books"
import { sequence, showFirstBook } from "../support"

const kit = pluginKit("@ex/nested", defineMessages({ nested: { en: "Nested", ja: "入れ子" } }))
const PLACE = "@matomezu/paper:item-place"
const COUNT = kit.definePluginStateOf<number>()({ id: "count", scope: "stage" })
const common = { title: "nested", when: () => true } as const

// 箱を x に置く
const PLACE_ONE = kit.defineCommand({
  ...common,
  id: "place-one",
  performs: [PLACE],
  permissionScope: "opened-page",
  run: (_ctx, a, x: number) => {
    a.perform(PLACE, { item: NEST_BOX, at: { x, y: 40 } }, { page: "p1" })
  },
})
// 箱を置き、もう 1 つ置くコマンドを run の中から呼ぶ
const PLACE_TWO = kit.defineCommand({
  ...common,
  id: "place-two",
  performs: [PLACE],
  permissionScope: "opened-page",
  run: (_ctx, a) => {
    a.perform(PLACE, { item: NEST_BOX, at: { x: 40, y: 40 } }, { page: "p1" })
    a.command(PLACE_ONE.id as never, 300 as never)
  },
})
// 数を 1 足す
const ADD_ONE = kit.defineCommand({
  ...common,
  id: "add-one",
  run: (_ctx, a) => a.updatePluginState(COUNT, n => (typeof n === "number" ? n : 0) + 1),
})
// 数を 10 にし、1 足すコマンドを呼び、さらに 100 足す
const ADD_AROUND = kit.defineCommand({
  ...common,
  id: "add-around",
  run: (_ctx, a) => {
    a.updatePluginState(COUNT, () => 10)
    a.command(ADD_ONE.id as never, undefined as never)
    a.updatePluginState(COUNT, n => (typeof n === "number" ? n : 0) + 100)
  },
})

function ready() {
  const store = createMatomezuInstance({
    plugins: BUILTIN,
    added: [kit.plugin({ commands: [PLACE_ONE, PLACE_TWO, ADD_ONE, ADD_AROUND], pluginStates: [COUNT] })],
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: SAMPLE_BOOKS,
    lang: "ja",
    newId: sequence(),
  })
  showFirstBook(store)
  store.actions.resizeStage("s1", { w: 1400, h: 1000 })
  return store
}

test("run の中から呼んだコマンドが行ったアクションは、外のコマンドと同じ画面の履歴の段に入る", () => {
  const store = ready()
  const items = () => pagesOf(store.state.getState().books.b1!)[0]?.items ?? []
  const before = items().length
  expect(store.actions.command("s1", PLACE_TWO.id as never, undefined as never)).toBe(true)
  expect(items().length).toBe(before + 2)
  expect(store.actions.command("s1", "@matomezu/base:undo")).toBe(true)
  expect(items().length).toBe(before)
})

test("run の中から呼んだコマンドは外が書いた値を読み、外が後から書けば、その上に重ねる。知らせは 1 回", () => {
  const store = ready()
  let told = 0
  store.state.subscribe(() => told++)
  expect(store.actions.command("s1", ADD_AROUND.id as never, undefined as never)).toBe(true)
  expect(pluginValueOf(store.state.getState().pluginValues, "s1", COUNT)).toBe(111)
  expect(told).toBe(1)
})
