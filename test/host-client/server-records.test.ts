// 常駐とつなぐホストクライアント（server.ts）: changed に載る設定・アノテーション・レコードと、読んでいる間に届いた知らせ
import { expect, test } from "bun:test"
import type { Annotation } from "../../web/src/core/annotation"
import { rawBooksOf } from "../../web/src/core/folders-unreadable"
import { serverClient } from "../../web/src/host-client/server"
import { WORKROOM } from "../../web/src/plugins/base/participant/workroom"
import { newStore } from "../support"
import { b1With, connected, dataOf, pageChangedOf } from "./fake-server"

// ページもフォルダも変えない changed（設定・アノテーション・レコードだけを載せる）
const quiet = (more: object) => ({
  pages: [],
  folders: [],
  books: [],
  actions: [],
  annotations: {},
  records: [],
  window: "",
  ...more,
})

test("changed に載った設定で設定を入れ替える", async () => {
  const { store, emit } = await connected()
  emit("changed", quiet({ settings: { lang: "en", skin: "@matomezu/base:dark" } }))
  expect(store.state.getState().settings).toMatchObject({ lang: "en", skin: "@matomezu/base:dark" })
})

test("アノテーションの知らせで、そのページのアノテーションを入れ替える（空の並びなら無くす）", async () => {
  const { store, emit } = await connected()
  const list: Annotation[] = [{ id: "c1", annotation: "@matomezu/base:note", anchors: ["x"], props: {} }]
  emit("annotations", { page: "p1", annotations: list })
  expect(store.state.getState().annotations).toEqual({ p1: list })
  emit("annotations", { page: "p1", annotations: [] })
  expect(store.state.getState().annotations).toEqual({})
})

test("changed に載ったレコードと進めた番号を当て、レコードが変わったときだけ、添えた窓がこの窓かで最後にフォーカスされた窓かを入れる", async () => {
  const { store, emit } = await connected()
  const MAIL = "@matomezu/base:mail"
  const mail = (id: string, order: number) => ({
    id,
    mail: "@matomezu/base:letter",
    from: "a",
    sentAt: "t",
    props: { title: id, body: "" },
    order,
  })
  emit(
    "changed",
    quiet({
      records: [
        { subject: MAIL, id: "m1", record: mail("m1", 1), version: 1 },
        { subject: MAIL, id: "m2", record: mail("m2", 2), version: 1 },
      ],
      counters: { [MAIL]: { mail: 3 } },
      window: "c1",
    }),
  )
  expect(Object.keys(store.state.getState().records[MAIL] ?? {})).toEqual(["m1", "m2"])
  expect(store.state.getState().counters).toEqual({ [MAIL]: { mail: 3 } })
  expect(store.state.getState().lastWindow).toBe(true)
  // レコードの変わらない知らせは、最後にフォーカスされた窓を変えない
  emit("changed", quiet({ settings: {}, window: "c2" }))
  expect(store.state.getState().lastWindow).toBe(true)
  emit(
    "changed",
    quiet({
      records: [
        { subject: MAIL, id: "m3", record: mail("m3", 3), version: 1 },
        { subject: MAIL, id: "m1", record: "removed", version: 0 },
      ],
      counters: { [MAIL]: { mail: 4 } },
      window: "c2",
    }),
  )
  expect(Object.keys(store.state.getState().records[MAIL] ?? {})).toEqual(["m2", "m3"])
  expect(store.state.getState().counters).toEqual({ [MAIL]: { mail: 4 } })
  expect(store.state.getState().lastWindow).toBe(false)
})

test("読んでいる間に届いた新しい版の知らせは、読んだ古い版で消さない", async () => {
  let answer = (_: Response) => {}
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient({
    fetch: () => new Promise<Response>(r => (answer = r)),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
    focused: () => false,
    onFocus: () => () => {},
    visible: () => true,
    onVisible: () => () => {},
    importModule: async () => ({}),
    addStyle: () => {},
    reload: () => {},
    later: () => () => {},
    newKey: () => "k",
    carried: () => undefined,
    onLeave: () => {},
    onBeforeLeave: () => {},
    now: () => 0,
  })
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  await Bun.sleep(0)
  // ページだけが版 3 に進み、ブックのフォルダは読んだ版のまま
  listeners.get("changed")?.(JSON.stringify(pageChangedOf(b1With("new"), "p1", 3)))
  answer(new Response(JSON.stringify({ ...dataOf([b1With("old")], { p1: 2 }), settings: null })))
  const { saved } = await loading
  expect(rawBooksOf(saved.pages, saved.folders)).toEqual([b1With("new")])
})

// 読み込みを始め、名乗った所で止めたホストクライアント（answer で読んだ状態を返す。listeners で知らせを送る。others は、読む頼みのほかの頼みの、パスごとの答え）
async function reading(others: Readonly<Record<string, unknown>> = {}) {
  let answer = (_: Response) => {}
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient({
    fetch: url =>
      url in others
        ? Promise.resolve(new Response(JSON.stringify(others[url])))
        : new Promise<Response>(r => (answer = r)),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
    focused: () => false,
    onFocus: () => () => {},
    visible: () => true,
    onVisible: () => () => {},
    importModule: async () => ({}),
    addStyle: () => {},
    reload: () => {},
    later: () => () => {},
    newKey: () => "k",
    carried: () => undefined,
    onLeave: () => {},
    onBeforeLeave: () => {},
    now: () => 0,
  })
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  await Bun.sleep(0)
  return { host, listeners, loading, answer: (r: Response) => answer(r) }
}

test("読んでいる間に届いたレコード・番号・設定・アノテーションの知らせは、読んだ状態の上に当て直し、消さない", async () => {
  const { host, listeners, loading, answer } = await reading()
  // 読んだ状態より後に足されたレコード（読んだ状態には無い）
  listeners.get("changed")?.(
    JSON.stringify(
      quiet({
        records: [{ subject: WORKROOM.id, id: "r1", record: { id: "r1" }, version: 1 }],
        counters: { [WORKROOM.id]: { room: 2 } },
        settings: { a: 1 },
      }),
    ),
  )
  listeners.get("annotations")?.(JSON.stringify({ page: "p1", annotations: [] }))
  answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, records: {}, counters: {} })))
  const saved = await loading
  expect(saved.settings).toEqual({ a: 1 })
  const store = newStore({ books: [], saved: saved.saved, observe: (bulk, answered) => host.observe(bulk, answered) })
  host.connect(store)
  expect(Object.keys(store.state.getState().records[WORKROOM.id] ?? {})).toEqual(["r1"])
  expect(store.state.getState().counters).toEqual({ [WORKROOM.id]: { room: 2 } })
})

test("読んでいる間に届いたホストの様子とほかのホストの様子の知らせは、読んだ古い物で消さない", async () => {
  const { host, listeners, loading, answer } = await reading()
  const peers = (label: string) => ({
    paired: [{ hostId: "h1", label, userLabel: "", state: "connected" }],
    found: [],
    requests: [],
  })
  listeners.get("host-peers")?.(JSON.stringify(peers("新しい")))
  const status = (name: string) => ({ hostId: "me", name, osHostName: "me", open: true })
  listeners.get("host-status")?.(JSON.stringify(status("新しい名前")))
  answer(
    new Response(
      JSON.stringify({ ...dataOf([b1With()]), settings: null, host: status("古い名前"), hostPeers: peers("古い") }),
    ),
  )
  const saved = await loading
  const store = newStore({ books: [], saved: saved.saved, observe: (bulk, answered) => host.observe(bulk, answered) })
  host.connect(store)
  expect(store.state.getState().hostPeers?.paired[0]?.label).toBe("新しい")
  expect(store.state.getState().hostStatus?.name).toBe("新しい名前")
})

// 読み終えたホストクライアント host を、読んだ物で作った store につなぎ、その状態を返す
const stateAfter = async ({ host, loading }: Awaited<ReturnType<typeof reading>>) => {
  const { saved } = await loading
  const store = newStore({ books: [], saved, observe: (bulk, answered) => host.observe(bulk, answered) })
  host.connect(store)
  return store.state.getState()
}

test("読んでいる間に届いた参加者の様子の知らせは、読んだ古い物で消さず、知らせの無い参加者は読んだ物にする", async () => {
  const r = await reading()
  r.listeners.get("participant-live")?.(JSON.stringify({ participant: "came", askingPermission: true }))
  r.listeners.get("participant-live")?.(JSON.stringify({ participant: "ended" }))
  r.answer(
    new Response(
      JSON.stringify({
        ...dataOf([b1With()]),
        settings: null,
        participantLive: { ended: { askingPermission: true }, same: { askingPermission: true } },
      }),
    ),
  )
  expect((await stateAfter(r)).participantLive).toEqual({
    came: { askingPermission: true },
    same: { askingPermission: true },
  })
})

test("読んでいる間に届いた、どこかの窓が進めているレコードの知らせは、読んだ古い物で消さない", async () => {
  const r = await reading()
  r.listeners.get("tended-records")?.(JSON.stringify({ records: ["new"] }))
  r.answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, tendedRecords: ["old"] })))
  expect((await stateAfter(r)).tendedRecords).toEqual(["new"])
})

test("読んでいる間に届いた AI の呼び出しの記録の知らせは、読んだ状態に無いレコードの物も残し、消えたレコードの物は戻さない", async () => {
  const r = await reading()
  const call = (seq: number) => ({ seq, time: `t${seq}`, tool: "view", outcome: "ok" })
  r.listeners.get("recorded-call")?.(JSON.stringify({ record: "made", call: call(1) }))
  r.listeners.get("recorded-call")?.(JSON.stringify({ record: "made", call: call(2) }))
  r.listeners.get("recorded-call")?.(JSON.stringify({ record: "gone" }))
  r.answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, recordedCalls: { gone: [call(3)] } })))
  const { recordedCalls } = await stateAfter(r)
  expect(Object.keys(recordedCalls)).toEqual(["made"])
  expect(recordedCalls.made?.map(c => c.seq)).toEqual([1, 2])
})

const update = (latest: string) => ({ state: "newer", version: "1.0.0", latest })

test("読んでいる間に届いた更新の様子の知らせは、読んだ古い物で消さない", async () => {
  const r = await reading()
  r.listeners.get("update-status")?.(JSON.stringify(update("1.0.2")))
  r.answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, update: update("1.0.1") })))
  expect((await stateAfter(r)).updateStatus).toMatchObject({ latest: "1.0.2" })
})

test("読んでいる間に届いた、新しい版の確かめの答えは、読んだ古い物で消さない", async () => {
  const r = await reading({ "api/update/check": update("1.0.2") })
  await r.host.checkUpdate()
  r.answer(new Response(JSON.stringify({ ...dataOf([b1With()]), settings: null, update: update("1.0.1") })))
  expect((await stateAfter(r)).updateStatus).toMatchObject({ latest: "1.0.2" })
})
