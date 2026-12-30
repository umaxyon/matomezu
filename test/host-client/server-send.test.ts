// 常駐とつなぐホストクライアント（server.ts）: 常駐に送るアクション: 断り・確かめ、つなぎ直しての送り直し、送れないときの待ちと 5xx（send-queue.ts）
import { expect, test } from "bun:test"
import { pageMetaRowOf } from "../../web/src/core/folders"
import { TIMED_OUT } from "../../web/src/core/perform-refusals"
import type { AnyPage } from "../../web/src/core/schema/book"
import { keepCarried } from "../../web/src/host-client/carried"
import { OFFLINE_MS } from "../../web/src/host-client/link-watch"
import { NO_DENIED_BY, NO_REFUSAL_KIND, SENT_TO_HOST } from "../../web/src/store/actions"
import { drawingPage, testBook } from "../lineup"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore } from "../support"
import {
  b1With,
  changedOf,
  connected,
  dataOf,
  fakeServer,
  flush,
  itemsOf,
  p1With,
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
  const answer = host.observe([done as never], false)
  await flush()
  const library = { pages: { p1: { before: { id: "p1" }, after: "none" } }, folders: {} }
  emit("changed", { pages: [], folders: [], books: [], client: "c1", seq: 1, results: [{}], library })
  expect(await answer).toEqual({ ok: true, results: [{}], library })
})

test("ack に載った書庫の前と後を行えた答えに、断りの種類と止めた認可ステップを断りの答えに渡す", async () => {
  const { host, emit } = await connected()
  const done = { action: "@matomezu/base:entry-trash", args: { entry: "b1" }, ids: [], lang: "ja", now: "", today: "" }
  const library = { pages: {}, folders: { b1: { before: { id: "b1" }, after: "none" } } }
  const ok = host.observe([done as never], false)
  await flush()
  emit("ack", { seq: 1, ok: true, reason: "", results: [{}], library })
  expect(await ok).toEqual({ ok: true, results: [{}], library })
  const ng = host.observe([done as never], false)
  await flush()
  emit("ack", { seq: 2, ok: false, reason: "denied", kind: "k", message: "m", permission: "p" })
  expect(await ng).toEqual({ ok: false, reason: "denied", kind: "k", message: "m", permission: "p" })
})

test("つなぎ直したら（2 度目の hello）、読み直した状態の上に確かめられていないアクションを出し、新しいつながりで同じ番号で送り直す", async () => {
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

// つなぎ直しを 2 回続け、読みの答えを 2 つとも止めた窓（1 つ目の読みは old、2 つ目の読みは next を読んでいる）
async function rereadingTwice() {
  const state = (book: ReturnType<typeof b1With>, version: number, note: string) => ({
    ...dataOf([book], { p1: version }),
    settings: { "@matomezu/base:lang": note },
    annotations: { p1: [{ id: note }] },
    records: { "@foo/a:thing": { r1: { id: "r1", name: note } } },
  })
  const s = await connected()
  const added = { ...SAMPLE_BOOKS[0]!, id: "b9", lineup: [{ ...p1With("z"), id: "p9" }] }
  const [old, next] = [state(b1With("old"), 2, "old"), state(b1With("new"), 3, "new")]
  const more = dataOf([added])
  const reads = s.holdReads()
  s.answer.data = old
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  s.answer.data = { ...next, pages: [...next.pages, ...more.pages], folders: [...next.folders, ...more.folders] }
  s.fail()
  s.emit("hello", { client: "c3" })
  await flush()
  expect(reads).toHaveLength(2)
  const received: Record<string, unknown>[] = []
  const receive = s.store.receive
  s.store.receive = (world, ...rest) => {
    received.push(world as never)
    receive(world, ...rest)
  }
  const expectNew = () => {
    expect(itemsOf(s.store)).toEqual(["new"])
    expect("b9" in s.store.state.getState().books).toBe(true)
    expect(received.at(-1)).toMatchObject({
      settings: next.settings,
      annotations: next.annotations,
      records: next.records,
    })
  }
  return { reads, expectNew }
}

test("前のつながりの読みが、つなぎ直したあとの読みより遅れて届いたら捨て、新しい状態を古い物に戻さない", async () => {
  const { reads, expectNew } = await rereadingTwice()
  reads[1]!()
  await flush()
  expectNew()
  reads[0]!()
  await flush()
  expectNew()
})

test("前のつながりの読みが先に届いたら、そのあとに届いた新しい読みの状態になる", async () => {
  const { reads, expectNew } = await rereadingTwice()
  reads[0]!()
  await flush()
  reads[1]!()
  await flush()
  expectNew()
})

test("最初の読みが、つなぎ直したあとの読みより遅れて届いても開け、常駐が起動したときに版を移し替えた数は知らせる", async () => {
  const s = fakeServer({
    ...dataOf([b1With("old")]),
    settings: null,
    migrated: [{ plugin: "@foo/a", pages: 2 }],
  })
  const reads = s.holdReads()
  const loading = s.host.load()
  s.emit("hello", { client: "c1" })
  await flush()
  s.answer.data = { ...dataOf([b1With("new")], { p1: 2 }), settings: null }
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  reads[1]!()
  await flush()
  reads[0]!()
  const loaded = await loading
  expect(loaded.saved).toMatchObject({ pages: [p1With("new")] })
  expect(loaded.unreadableNotice?.migrated).toEqual([{ plugin: "@foo/a", pages: 2 }])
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

test("常駐が 5xx を返したアクションの送り直しを待つ間に編集を続けても、待ち終わるまで送らず、常駐が直れば全部を順に送る", async () => {
  const s = await connected()
  s.answer.perform = () => 500
  for (let i = 0; i < 4; i++) {
    place(s.store)
    await flush()
  }
  expect(s.performs().map(p => p.seq)).toEqual([1])
  expect(itemsOf(s.store)).toEqual(["n1", "n2", "n3", "n4"])
  expect(s.store.state.getState().toasts).toEqual([])
  s.answer.perform = () => 200
  s.tick()
  await flush()
  expect(s.performs().map(p => p.seq)).toEqual([1, 1, 2, 3, 4])
})

test("送り直しを待つ間につなぎ直したら、待たずに送り、前の待ちが過ぎても重ねて送らない", async () => {
  const s = await connected()
  s.answer.perform = () => 500
  place(s.store)
  await flush()
  s.answer.perform = () => 200
  expect(await resentOnReconnect(s, "c2")).toHaveLength(1)
  s.tick()
  await flush()
  expect(s.performs()).toHaveLength(2)
})

test("送り直しを待っているアクションが確かめ終わったら、次の編集は待たずに送る", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  s.emit("ack", { seq: 1, ok: true, reason: "" })
  s.answer.perform = () => 200
  place(s.store)
  await flush()
  expect(s.performs().map(p => p.seq)).toEqual([1, 2])
})

test("常駐が断りの文言を添えて断ったら、画面から消し、トーストはその文言で出す", async () => {
  const s = await connected()
  place(s.store)
  await flush()
  const message = "The data written by another version of the plugin is kept, so this cannot be written"
  s.emit("ack", { seq: 1, ok: false, reason: "refused", kind: "other-version-record", message })
  await flush()
  expect(itemsOf(s.store)).toEqual([])
  expect(s.store.state.getState().toasts.map(t => t.message)).toEqual([message])
})

test("常駐が時間切れで断ったら、画面から消し、トーストの 2 行目に原因を出す。ほかの断りには出さない", async () => {
  const toastOf = async (kind?: string) => {
    const s = await connected()
    place(s.store)
    await flush()
    s.emit("ack", { seq: 1, ok: false, reason: "refused", ...(kind ? { kind } : {}) })
    await flush()
    expect(itemsOf(s.store)).toEqual([])
    return s.store.state.getState().toasts.map(({ id: _, ...toast }) => toast)
  }
  const plain = { kind: "warn" as const, message: "An edit could not be saved" as const }
  expect(await toastOf(TIMED_OUT)).toEqual([{ ...plain, detail: { message: "Timed out" } }])
  expect(await toastOf("title-taken")).toEqual([plain])
  expect(await toastOf()).toEqual([plain])
})

test("切れている間の編集を、つなぎ直して常駐が続けて断ったら、画面から消し、トーストを 1 つだけ出す", async () => {
  const s = await connected()
  s.fail()
  place(s.store)
  await flush()
  place(s.store)
  await flush()
  s.emit("hello", { client: "c2" })
  await flush()
  s.emit("ack", { seq: 1, ok: false, reason: "refused" })
  s.emit("ack", { seq: 2, ok: false, reason: "refused" })
  await flush()
  expect(itemsOf(s.store)).toEqual([])
  expect(s.store.state.getState().toasts.map(t => t.message)).toEqual(["An edit could not be saved"])
})

test("常駐の答えを待つ呼び手がいる物（performConfirmed）が断られても、送る列はトーストを出さない", async () => {
  const { store, emit } = await connected()
  const answer = store.actions.performConfirmed(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: 0, y: 0 }, crowd: "push" },
    { page: "p1" },
  )
  await flush()
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  expect(await answer).toMatchObject({ ok: false })
  expect(store.state.getState().toasts).toEqual([])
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

// 常駐のデータの形 dataVersion（データを入れ替えた印 restored）の窓として読んで、インスタンスとつなぐ（読み直す前の窓が運んだ物 carried を受ける）
async function opened(carried?: string, hello: Record<string, unknown> = {}, dataVersion = 3, restored?: string) {
  const s = fakeServer()
  if (carried !== undefined) s.carry(carried)
  const loading = s.host.load()
  s.emit("hello", { client: "c2", build: { version: "v1", dataVersion, ...(restored ? { restored } : {}) }, ...hello })
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: (bulk, answered) => s.host.observe(bulk, answered) })
  s.host.connect(store)
  await flush()
  return { ...s, store }
}

// 送れないままのアクションバルクを 2 つ持った窓が、離れるときに運ぶ物
async function leftWithTwo() {
  const s = fakeServer()
  const loading = s.host.load()
  s.emit("hello", { client: "c1", build: { version: "v1", dataVersion: 3 } })
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: (bulk, answered) => s.host.observe(bulk, answered) })
  s.host.connect(store)
  s.answer.perform = () => null
  place(store)
  await flush()
  place(store)
  await flush()
  return { ...s, carried: s.leave() }
}

test("窓を離れるときは、まだ確かめられていないアクションバルクを運び、読み直した窓がつないでから、送った順に同じ番号で送り、画面にも出す", async () => {
  const before = await leftWithTwo()
  const after = await opened(before.carried)
  expect(after.performs().map(p => [p.client, p.key])).toEqual([
    ["c2", "k1"],
    ["c2", "k2"],
  ])
  expect(itemsOf(after.store)).toEqual(["n1", "n2"])
})

test("窓を離れるときは、まだ送り届けていないアクションバルクを、送った順に同じ番号で 1 つの頼みにまとめ、窓が閉じても届くように送る", async () => {
  const before = await leftWithTwo()
  expect(before.leftBulks()).toEqual([
    {
      client: "c1",
      keepalive: true,
      bulks: [
        [1, "k1"],
        [2, "k2"],
      ],
    },
  ])
})

test("まだ送り届けていないアクションバルクが、離れるときに送れる大きさ（バイト数）に全部は入らなければ、入る先頭の分だけを送り、離れる前に確かめる", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  expect(s.asksOnLeave()).toBe(false)
  // 25,000 字は、字の数では上限に入り、UTF-8 のバイト数では超える
  s.store.actions.perform("@matomezu/base:page-update", { title: "あ".repeat(25_000) }, { page: "p1" })
  await flush()
  place(s.store)
  await flush()
  expect(s.asksOnLeave()).toBe(true)
  s.leave()
  expect(s.leftBulks().map(l => l.bulks)).toEqual([[[1, "k1"]]])
})

test("運ばれたアクションバルクは、書いた窓が開いたときとデータの形が違う常駐にも、ビジターの窓からも送らず、ログに残してトーストで知らせる", async () => {
  const before = await leftWithTwo()
  const changed = await opened(before.carried, {}, 4)
  expect(changed.performs()).toEqual([])
  expect(changed.logged().map(l => l[1])).toContain(
    "dropped 2 carried actions: written for data 3 (restored -), the server has 4 (restored -) (user)",
  )
  expect(changed.store.state.getState().toasts.map(t => t.message)).toEqual(["An edit could not be saved"])
  const visitor = await opened(before.carried, { role: "visitor" })
  expect(visitor.performs()).toEqual([])
  // データをリストアした常駐にも送らない（前のデータの上で書いた物なので）
  const restored = await opened(before.carried, {}, 3, "r1")
  expect(restored.performs()).toEqual([])
})

test("運ぶ物が置き場に入らなければ、アクションバルクを外して数だけにし、それでも入らなければ知らせと数だけにする", () => {
  const carried = {
    notice: { moved: [], returned: 1 },
    unfinished: [{ plugin: "ex", text: "書きかけ" }],
    unconfirmed: { dataVersion: 3, bulks: [{ key: "k1", done: [{ action: "a" }] }] },
  }
  const kept: string[] = []
  const room = (size: number) => (v: string) => {
    if (v.length > size) throw new Error("QuotaExceededError")
    kept.push(v)
  }
  keepCarried(JSON.stringify(carried), room(10_000))
  keepCarried(JSON.stringify(carried), room(JSON.stringify(carried).length - 1))
  keepCarried(JSON.stringify(carried), room(60))
  expect(kept.map(v => JSON.parse(v))).toEqual([
    carried,
    { notice: carried.notice, unfinished: carried.unfinished, dropped: 1 },
    { notice: carried.notice, dropped: 1 },
  ])
})

test("データの形を知らせない常駐につないだ窓は、アクションバルクを運ばずに数だけ運び、読み直した窓がトーストで知らせる", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  const carried = s.leave()
  expect(JSON.parse(carried ?? "{}")).toEqual({ dropped: 1 })
  const after = await opened(carried)
  expect(after.performs()).toEqual([])
  expect(after.store.state.getState().toasts.map(t => t.message)).toEqual(["An edit could not be saved"])
})

test("常駐につながる前に窓を離れたら、運ばれたアクションバルクと運べなかった数を、そのまま運び直す", async () => {
  const before = await leftWithTwo()
  const carried = JSON.stringify({ ...JSON.parse(before.carried ?? "{}"), dropped: 1 })
  const s = fakeServer()
  s.carry(carried)
  const loading = s.host.load()
  expect(JSON.parse(s.leave() ?? "{}")).toEqual(JSON.parse(carried))
  s.fail()
  await expect(loading).rejects.toBeDefined()
})

test("知らせのつながりが切れてすぐ離れる窓は、まだ送り届けていないアクションバルクを送り、長く切れていた窓は送らない", async () => {
  const soon = await leftWithTwo()
  soon.fail()
  soon.pass(999)
  soon.leave()
  expect(soon.leftBulks()).toHaveLength(2)
  soon.pass(1)
  soon.leave()
  expect(soon.leftBulks()).toHaveLength(2)
})

test("まだ確かめられていないアクションバルクがある窓は、長く切れていて離れるときに送らないなら、離れる前に確かめる", async () => {
  const s = await leftWithTwo()
  expect(s.asksOnLeave()).toBe(false)
  s.fail()
  s.pass(999)
  expect(s.asksOnLeave()).toBe(false)
  s.pass(1)
  expect(s.asksOnLeave()).toBe(true)
  const none = await connected()
  none.fail()
  none.pass(1000)
  expect(none.asksOnLeave()).toBe(false)
})

// b1 は中身を持ち、b2 の q1 はページメタだけの常駐とつないだ store
const connectedWithMeta = () => {
  const data = dataOf([SAMPLE_BOOKS[0]!, testBook("b2", "B", [drawingPage("q1", { title: "設計" })])])
  const pages = data.pages.map(p => (p.id === "q1" ? { ...p, page: pageMetaRowOf(p.page as AnyPage) } : p))
  return connected(fakeServer({ ...data, pages, settings: null }))
}
const rename = ["@matomezu/base:page-update", { title: "改" }, { page: "q1" }] as const

test("画面で先に行った物と、先に行わずに送った物の混じったバルクが断られたら、画面の変更を戻してトーストで知らせる", async () => {
  const { store, emit } = await connectedWithMeta()
  place(store)
  expect(store.actions.perform(...rename)).toMatchObject({ result: SENT_TO_HOST })
  await flush()
  expect(itemsOf(store)).toHaveLength(1)
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  await flush()
  expect(itemsOf(store)).toEqual([])
  expect(store.state.getState().toasts.map(t => t.message)).toEqual(["An edit could not be saved"])
})

test("混じったバルクでも、断りを performConfirmed の呼び手が受けるなら、トーストを出さない", async () => {
  const { store, emit } = await connectedWithMeta()
  place(store)
  const answer = store.actions.performConfirmed(...rename)
  await flush()
  emit("ack", { seq: 1, ok: false, reason: "refused" })
  expect(await answer).toMatchObject({ ok: false })
  expect(store.state.getState().toasts).toEqual([])
})
