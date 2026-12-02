// ビジターの窓（actor がビジターの store）は、アクションを行えず、行えるかの問い（コマンドの押せるか）も、ビジターとして答える
import { expect, test } from "bun:test"
import { VISITOR } from "../../web/src/core/actor"
import { type CommandId, isEnabled, isShown } from "../../web/src/store/commands"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore, worldRows } from "../support"

test("ビジターの窓の store は、アクションを断り（理由は visitor）、状態は変えない", () => {
  const store = newStore({ actor: VISITOR })
  const before = store.state.getState()
  expect(store.actor).toEqual(VISITOR)
  expect(store.actions.perform("@matomezu/base:book-create", { title: "新しい本" })).toMatchObject({
    ok: false,
    reason: "not-allowed",
    because: "visitor",
  })
  expect(store.state.getState().folders).toBe(before.folders)
})

test("ビジターの窓では、利用者だけが行うアクションも、引数が形に合わないアクションも、ビジターだから断る", () => {
  const store = newStore({ actor: VISITOR })
  const refused = { reason: "not-allowed", because: "visitor" }
  expect(
    store.actions.perform("@matomezu/base:mark-add", { workroom: "w", anchors: ["x"] }, { page: "p1" }),
  ).toMatchObject(refused)
  expect(store.actions.perform("@matomezu/base:page-update", { nonsense: 1 } as never, { page: "p1" })).toMatchObject(
    refused,
  )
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

test("ビジターの窓では、shownToVisitors を書いていないコマンドは、出さず押せない（キーからも呼べない）。書いたコマンドは出る", () => {
  const visitor = newStore({ actor: VISITOR })
  const state = visitor.state.getState()
  const commands = [...visitor.catalog.store.commands.values()]
  const hidden = commands.filter(c => !c.shownToVisitors)
  expect(hidden.length).toBeGreaterThan(0)
  for (const c of hidden)
    for (const at of ["s1", ""]) {
      expect([c.id, at, isShown(visitor, state, at, c.id as CommandId)]).toEqual([c.id, at, false])
      expect([c.id, at, isEnabled(visitor, state, at, c.id as CommandId)]).toEqual([c.id, at, false])
    }
  expect(isShown(visitor, state, "s1", "@matomezu/base:zoom-in")).toBe(true)
  const user = newStore()
  expect(isShown(user, user.state.getState(), "s1", "@matomezu/base:page-new")).toBe(true)
})

test("shownToVisitors を書いたコマンドが行うアクションは、どれもその窓の中だけで行えるアクション（visitorLocal）", () => {
  const store = newStore()
  for (const c of store.catalog.store.commands.values())
    if (c.shownToVisitors)
      for (const action of c.performs ?? [])
        expect([c.id, action, store.catalog.core.actions.get(action)?.visitorLocal]).toEqual([c.id, action, true])
})

test("ビジターの窓は、shownToVisitors を書かないスクリーン（郵便箱）を開かず、画面の場所が名指しても開かない（利用者の窓は開く）", () => {
  const MAILBOX = "@matomezu/base:mailbox-screen"
  const defs = (store: ReturnType<typeof newStore>) => store.state.getState().window.screens.map(s => s.def)
  const user = newStore()
  expect(user.actions.openScreen(MAILBOX, {})).toBe(true)
  const address = user.address()
  expect(defs(user)).toContain(MAILBOX)
  const visitor = newStore({ actor: VISITOR })
  expect(visitor.actions.openScreen(MAILBOX, {})).toBe(false)
  visitor.locate(address)
  expect(defs(visitor)).not.toContain(MAILBOX)
  expect(defs(visitor).length).toBeGreaterThan(0)
})
