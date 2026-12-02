// 常駐とつなぐホストクライアント（server.ts）: 常駐に送るアクション: 断り・確かめ、つなぎ直しての送り直し、送れないときの待ちと 5xx（send-queue.ts）
import { expect, test } from "bun:test"
import { OFFLINE_MS } from "../../web/src/host-client/link-watch"
import { NO_DENIED_BY, NO_REFUSAL_KIND } from "../../web/src/store/actions"
import {
  b1With,
  changedOf,
  connected,
  dataOf,
  flush,
  itemsOf,
  pageChangedOf,
  place,
  resentOnReconnect,
} from "./fake-server"

test("断られた（ack で確かめ終わり、変わったブックが来ない）アクションは画面から消える", async () => {
  const { store, emit } = await connected()
  place(store)
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  expect(itemsOf(store)).toEqual([])
})

test("断られたアクションを入れた画面の履歴の段は捨て、performConfirmed は常駐の断りの理由を返す", async () => {
  const { store, emit } = await connected()
  const answer = store.actions.performConfirmed(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
  await Promise.resolve()
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
  emit("ack", { seq: 1, ok: false, reason: "being-edited" })
  expect(await answer).toEqual({
    ok: false,
    reason: "being-edited",
    kind: NO_REFUSAL_KIND,
    permission: NO_DENIED_BY,
    by: "host",
  })
  expect(itemsOf(store)).toEqual([])
  expect(store.state.getState().history.b1?.undo).toEqual([])
})

test("行えたアクションの画面の履歴の段は残し、performConfirmed は行った結果を返す", async () => {
  const { store, emit } = await connected()
  const answer = store.actions.performConfirmed(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
  await Promise.resolve()
  const id = itemsOf(store)[0] as string
  emit("changed", pageChangedOf(b1With(id), "p1", 2, { client: "c1", seq: 1 }))
  emit("ack", { seq: 1, ok: true, reason: "" })
  expect(await answer).toMatchObject({ ok: true })
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
})

test("自分のバルクの changed に載った結果と書庫の前と後を、そのバルクの答えに渡す", async () => {
  const { host, emit } = await connected()
  const done = { action: "@matomezu/base:entry-trash", args: { entry: "b1" }, ids: [], lang: "ja", now: "", today: "" }
  const answer = host.observe([done as never])
  await flush()
  const library = { pages: { p1: { before: { id: "p1" }, after: "none" } }, folders: {} }
  emit("changed", { pages: [], folders: [], books: [], client: "c1", seq: 1, results: [{}], library })
  expect(await answer).toEqual({ ok: true, results: [{}], library })
})

test("ack に載った書庫の前と後を行えた答えに、断りの種類と止めた認可ステップを断りの答えに渡す", async () => {
  const { host, emit } = await connected()
  const done = { action: "@matomezu/base:entry-trash", args: { entry: "b1" }, ids: [], lang: "ja", now: "", today: "" }
  const library = { pages: {}, folders: { b1: { before: { id: "b1" }, after: "none" } } }
  const ok = host.observe([done as never])
  await flush()
  emit("ack", { seq: 1, ok: true, reason: "", results: [{}], library })
  expect(await ok).toEqual({ ok: true, results: [{}], library })
  const ng = host.observe([done as never])
  await flush()
  emit("ack", { seq: 2, ok: false, reason: "denied", kind: "k", permission: "p" })
  expect(await ng).toEqual({ ok: false, reason: "denied", kind: "k", permission: "p" })
})

test("つなぎ直したら（2 度目の hello）、読み直した世界の上に確かめられていないアクションを出し、新しいつながりで同じ番号で送り直す", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c9" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual(["n1"])
  expect(s.performs().map(p => [p.client, p.seq, p.key])).toEqual([
    ["c1", 1, "k1"],
    ["c9", 1, "k1"],
  ])
  s.emit("ack", { seq: 1, ok: true, reason: "" })
  expect(await resentOnReconnect(s, "c10")).toEqual([])
})

test("常駐を起動し直して、つなぎ直した窓の id が前と同じでも、答えの来なかったアクションを送り直す", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c1" })
  await flush()
  expect(s.performs().map(p => [p.client, p.seq, p.key])).toEqual([
    ["c1", 1, "k1"],
    ["c1", 1, "k1"],
  ])
})

test("つなぎ直したときに読めなければ、少し待って読み直し、その間に変わったブックも出す", async () => {
  const s = await connected()
  s.fail()
  s.answer.read = () => 404
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual([])
  s.answer.read = () => 200
  s.answer.data = { ...dataOf([b1With("later")], { p1: 5 }), settings: null }
  s.tick()
  await flush()
  expect(s.reads()).toBe(3)
  expect(itemsOf(s.store)).toEqual(["later"])
  expect(s.logged().map(l => l[1])).toEqual([
    "lost the connection to the server",
    "reconnected as c2 (was c1): sending 0 actions again",
    "could not read the server again: NoServer",
    "took page p1 v5; the window had v1",
  ])
})

test("つなぎ直して読み直すと、常駐に無くなったブックは消える。読んでいる間に届いたブックは残す", async () => {
  const s = await connected()
  s.answer.data = { pages: [], folders: [], settings: null }
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect("b1" in s.store.state.getState().books).toBe(false)
  expect(s.logged().map(l => l[1])).toContain("removed page p1; the server does not have it")
  expect(s.logged().map(l => l[1])).toContain("removed folder b1; the server does not have it")
  s.emit("changed", changedOf(b1With("x"), 7))
  s.fail()
  s.emit("hello", { client: "c3" })
  s.emit("changed", changedOf(b1With("y"), 8))
  await flush()
  expect(itemsOf(s.store)).toEqual(["y"])
})

test("送れなかったアクションは消さず、切れている間の編集とまとめて、つながったら順に送る", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  s.fail()
  place(s.store)
  await flush()
  expect(s.performs()).toHaveLength(1) // 切れている間は送らない
  expect(itemsOf(s.store)).toEqual(["n1", "n2"])
  s.answer.perform = () => 200
  s.emit("hello", { client: "c2" })
  await flush()
  expect(
    s
      .performs()
      .slice(1)
      .map(p => [p.client, p.seq, p.key]),
  ).toEqual([
    ["c2", 1, "k1"],
    ["c2", 2, "k2"],
  ])
})

test("常駐が 5xx を返したアクションは、しばらくして送り直し、何度も返したら外してトーストで知らせる", async () => {
  const s = await connected()
  s.answer.perform = () => 500
  place(s.store)
  await flush()
  s.tick()
  await flush()
  expect(s.performs()).toHaveLength(2)
  s.tick()
  await flush()
  expect(s.performs()).toHaveLength(3)
  s.answer.perform = () => 200
  expect(await resentOnReconnect(s, "c9")).toEqual([])
  expect(itemsOf(s.store)).toEqual([])
  expect(s.store.state.getState().toasts).toMatchObject([{ kind: "warn", message: "An edit could not be saved" }])
})

test("断られたアクションは、つなぎ直しても送り直さない", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  s.emit("ack", { seq: 1, ok: false, reason: "refused" })
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.performs()).toHaveLength(1)
})

test("つながりが長く切れたままなら store に知らせ、つながったら戻す（一瞬切れただけなら知らせない）", async () => {
  const s = await connected()
  s.fail()
  s.emit("hello", { client: "c2" })
  s.tick()
  expect(s.store.state.getState().offline).toBe(false)
  s.fail()
  s.tick(OFFLINE_MS)
  expect(s.store.state.getState().offline).toBe(true)
  s.emit("hello", { client: "c3" })
  expect(s.store.state.getState().offline).toBe(false)
})
