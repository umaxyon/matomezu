// ビジターの窓（actor がビジターの store）は、アクションを行えず、行えるかの問い（コマンドの押せるか）も、ビジターとして答える
import { expect, test } from "bun:test"
import { VISITOR } from "../../web/src/core/actor"
import { isEnabled } from "../../web/src/store/commands"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore, worldRows } from "../support"

test("ビジターの窓の store は、アクションを断り（理由は visitor）、状態は変えない", () => {
  const store = newStore({ actor: VISITOR })
  const before = store.state.getState()
  expect(before.actor).toEqual(VISITOR)
  expect(store.actions.perform("@matomezu/base:book-create", { title: "新しい本" })).toMatchObject({
    ok: false,
    reason: "not-allowed",
    because: "visitor",
  })
  expect(store.state.getState().folders).toBe(before.folders)
})

test("ビジターの窓では、アクションを行うコマンドは押せない（利用者の窓では押せる）", () => {
  const enabled = (store: ReturnType<typeof newStore>) =>
    isEnabled(store, store.state.getState(), "s1", "@matomezu/base:page-new")
  expect(enabled(newStore())).toBe(true)
  expect(enabled(newStore({ actor: VISITOR }))).toBe(false)
})

const FLOW = "@matomezu/base:print-preview-flow"
const flowOf = (store: ReturnType<typeof newStore>) =>
  (store.state.getState().books.b1 as { settings?: Record<string, unknown> }).settings?.[FLOW]

test("ビジターの窓でも、その窓の中だけで行えるアクション（visitorLocal）は行え、常駐に送らず、画面の履歴にも入れない。常駐から読み直しても、行い直して残る", async () => {
  const sent: unknown[] = []
  const store = newStore({
    actor: VISITOR,
    observe: bulk => {
      sent.push(bulk)
      return Promise.resolve({ ok: true })
    },
  })
  const world = { ...worldRows(SAMPLE_BOOKS), settings: {} }
  store.receive(world, [])
  expect(
    store.actions.perform("@matomezu/base:print-preview-update", { entry: "b1", settings: { [FLOW]: "row" } }).ok,
  ).toBe(true)
  expect(flowOf(store)).toBe("row")
  await Bun.sleep(1) // アクションバルクは同期の流れが終わってから閉じる
  expect(sent).toEqual([])
  expect(store.state.getState().history).toEqual({})
  // 常駐がほかの変わりを知らせて読み直しても（常駐の世界には無い）、この窓の中では残る
  store.receive(world, [])
  expect(flowOf(store)).toBe("row")
  // 利用者の窓に作り直す（読み込み直す）と消える
  const again = newStore({ actor: VISITOR })
  again.receive(world, [])
  expect(flowOf(again)).not.toBe("row")
})

test("利用者の窓では、visitorLocal のアクションも、ほかと同じに常駐に送る", async () => {
  const sent: unknown[] = []
  const store = newStore({
    observe: bulk => {
      sent.push(bulk)
      return Promise.resolve({ ok: true })
    },
  })
  store.actions.perform("@matomezu/base:print-preview-update", { entry: "b1", settings: { [FLOW]: "row" } })
  await Bun.sleep(1)
  expect(sent).toHaveLength(1)
})

test("ビジターの窓の中だけで行った物は、常駐から読み直して行い直せなければ捨て、後で同じ物が戻っても効き返さない", async () => {
  const store = newStore({ actor: VISITOR })
  const world = { ...worldRows(SAMPLE_BOOKS), settings: {} }
  store.receive(world, [])
  store.actions.perform("@matomezu/base:print-preview-update", { entry: "b1", settings: { [FLOW]: "row" } })
  await Bun.sleep(1)
  store.receive({ ...worldRows(SAMPLE_BOOKS.filter(b => b.id !== "b1")), settings: {} }, [])
  expect(store.state.getState().books.b1).toBeUndefined()
  store.receive(world, [])
  expect(flowOf(store)).not.toBe("row")
})
