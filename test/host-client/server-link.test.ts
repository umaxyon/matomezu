// 常駐とつなぐホストクライアント（server.ts）: つながりの見張り: warning とログ、触れた時刻、黙って切れたときのつなぎ直し（link-watch.ts）
import { expect, test } from "bun:test"
import { QUIET_MS } from "../../web/src/host-client/link-watch"
import { SAMPLE_BOOKS } from "../sample-books"
import { b1With, connected, dataOf, fakeServer, flush, itemsOf, pageChangedOf, place } from "./fake-server"

test("画面が見つけた warning は、つながりの id を添えて常駐に知らせ、つなぎ直すたびに知らせ直す", async () => {
  const { host, sent, emit } = await connected()
  const w016 = { code: "W016" as const, plugin: "acme", params: { widget: "acme:w", target: "acme:x", slot: "top" } }
  host.reportWarnings([w016])
  emit("hello", { client: "c2" })
  await Promise.resolve()
  expect(sent.filter(x => x.url === "api/warnings")).toEqual([
    { url: "api/warnings", client: "c1", warnings: [w016] },
    { url: "api/warnings", client: "c2", warnings: [w016] },
  ])
})

test("ブックに触れた時刻は、読んだ一覧と touched の知らせで持ち、store に入れる（古い知らせでは戻さない）", async () => {
  const server = fakeServer({
    ...dataOf([SAMPLE_BOOKS[0]!]),
    settings: null,
    touched: { b1: "2026-10-27T01:00:00Z" },
  })
  const { store, emit } = await connected(server)
  expect(store.state.getState().touched).toEqual({ b1: "2026-10-27T01:00:00Z" })
  emit("touched", { book: "unsaved", at: "2026-10-27T02:00:00Z" })
  emit("touched", { book: "b1", at: "2026-10-27T00:00:00Z" })
  expect(store.state.getState().touched).toEqual({ b1: "2026-10-27T01:00:00Z", unsaved: "2026-10-27T02:00:00Z" })
})

test("切れている間に書き残した事は、つなぎ直してから新しいつながりの id で常駐のログに送る", async () => {
  const s = await connected()
  s.fail()
  expect(s.logged()).toEqual([])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.logged()).toEqual([
    ["c2", "lost the connection to the server"],
    ["c2", "reconnected as c2 (was c1): sending 0 actions again"],
  ])
})

test("常駐のログに送れない（5xx）行は、つなぎ直したときに一緒に送る。4xx なら捨てる。読み直した版が画面の版より古ければ画面の版を残す", async () => {
  const s = await connected()
  s.answer.log = () => 400
  s.emit("changed", pageChangedOf(b1With("x"), "p1", 3))
  s.emit("changed", pageChangedOf(b1With("x"), "p1", 1))
  s.answer.log = () => 500
  s.emit("changed", pageChangedOf(b1With("old"), "p1", 2))
  await flush()
  s.answer.log = () => 200
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(itemsOf(s.store)).toEqual(["x"])
  expect(s.logged().slice(2)).toEqual([
    ["c2", "kept page p1 v3; the notice had v2"],
    ["c2", "lost the connection to the server"],
    ["c2", "reconnected as c2 (was c1): sending 0 actions again"],
    ["c2", "kept page p1 v3; the server has v1"],
  ])
})

test("知らせが QUIET_MS 届かなければ、黙って切れたとみて閉じてつなぎ直し、読み直してアクションを送り直す", async () => {
  const s = await connected()
  s.answer.perform = () => null
  place(s.store)
  await flush()
  s.answer.perform = () => 200
  s.answer.data = { ...dataOf([b1With("ai")], { p1: 2 }), settings: null }
  s.tick(QUIET_MS)
  expect([s.opened(), s.closed()]).toEqual([2, 1])
  // つなぎ直したつながりが hello を返さなければ、また閉じてつなぎ直す（ログは 1 度だけ）
  s.tick(QUIET_MS)
  expect([s.opened(), s.closed()]).toEqual([3, 2])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(itemsOf(s.store)).toEqual(["ai", "n1"])
  expect(s.performs().map(p => p.client)).toEqual(["c1", "c2"])
  // 新しい版の p1 は、読み直しより先に、つなぎ直して名乗った答えで届く
  expect(s.logged().map(l => l[1])).toEqual([
    "no event for 60s; connecting again",
    "reconnected as c2 (was c1): sending 1 actions again",
  ])
})

test("keep などの知らせが届くたびに、黙って切れたとみるまでの待ちを始め直す", async () => {
  const s = await connected()
  expect([s.scheduled(QUIET_MS), s.waiting(QUIET_MS)]).toEqual([1, 1])
  s.emit("keep", {})
  s.emit("keep", {})
  expect([s.scheduled(QUIET_MS), s.waiting(QUIET_MS)]).toEqual([3, 1])
  expect(s.opened()).toBe(1)
  // 止めると見張りも止まる
  s.stop()
  expect(s.waiting(QUIET_MS)).toBe(0)
})

test("つなぎ直したら、見ているものを新しいつながりの id で知らせ直す", async () => {
  const s = await connected()
  s.fail()
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.sent.filter(x => x.url === "api/view").map(x => x.client)).toEqual(["c1", "c2"])
})

test("フォーカスされたとき、壁時計で QUIET_MS 何も届いていなければ、待ちを待たずにつなぎ直す", async () => {
  const s = await connected()
  s.pass(QUIET_MS - 1)
  s.focus()
  expect(s.opened()).toBe(1)
  s.emit("keep", {})
  s.pass(QUIET_MS)
  s.focus()
  expect([s.opened(), s.closed()]).toEqual([2, 1])
  expect(s.logged().map(l => l[1])).toEqual([])
  s.emit("hello", { client: "c2" })
  await flush()
  expect(s.reads()).toBe(2)
  expect(s.logged().map(l => l[1])).toEqual([
    "no event for 60s by the clock; connecting again",
    "reconnected as c2 (was c1): sending 0 actions again",
  ])
})
