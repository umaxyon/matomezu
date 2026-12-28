// 常駐とつなぐホストクライアント（server.ts）: 常駐とのそのほかのやり取り: コントロールセンター、AI の変更の知らせ、参加者、画面だけの口、版の食い違い、ほかのホスト、ビジターの窓
import { expect, test } from "bun:test"
import { VISITOR } from "../../web/src/core/actor"
import { BROKEN } from "../../web/src/core/folders"
import { NOT_INSIDE, PURGED } from "../../web/src/core/library-settle"
import { OFFLINE_MS } from "../../web/src/host-client/link-watch"
import { serverClient } from "../../web/src/host-client/server"
import { SAMPLE_BOOKS } from "../sample-books"
import { newStore, showCenter } from "../support"
import { connected, dataOf, fakeServer, flush, place } from "./fake-server"

test("コントロールセンターがカレントスクリーンの間は、見ているものを current と hidden に分けて知らせる", async () => {
  const s = await connected()
  showCenter(s.store)
  expect(s.sent.at(-1)?.view).toEqual({
    current: "plain-screen",
    hidden: {
      entry: { kind: "book", id: "b1" },
      page: "p1",
      mode: "edit",
      selection: [],
      stage: "s1",
      stages: [{ id: "s1", entry: { kind: "book", id: "b1" }, page: "p1", mode: "edit" }],
      canSplit: true,
    },
  })
})

test("AI の変更を見た・見られず消えた知らせは、1 つずつ常駐に送る。送れない・5xx なら溜めて次に送るときに順に送り直し、4xx なら捨てる", async () => {
  const s = await connected()
  const seen = (act: string) => ({ act, places: ["p1"], outcome: "seen" }) as const
  s.host.reportAIEditTicket(seen("a1"))
  await flush()
  expect(s.tickets()).toEqual([seen("a1")])
  s.answer.tickets = () => 500
  s.host.reportAIEditTicket(seen("a2"))
  await flush()
  s.answer.tickets = () => null
  s.host.reportAIEditTicket(seen("a3"))
  await flush()
  expect(s.tickets().map(t => t.act)).toEqual(["a1", "a2", "a2"])
  s.answer.tickets = () => 400
  s.host.reportAIEditTicket(seen("a4"))
  await flush()
  s.answer.tickets = () => 200
  s.host.reportAIEditTicket(seen("a5"))
  await flush()
  expect(s.tickets().map(t => t.act)).toEqual(["a1", "a2", "a2", "a2", "a3", "a4", "a5"])
})

test("参加者の最後に呼ばれた時刻の知らせは、新しい物だけを使い、同じか古い物は捨てる", async () => {
  const s = await connected()
  const calls = () => s.store.state.getState().participantCalls
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T10:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T09:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T10:00:00Z" })
  expect(calls()).toEqual({ p1: "2026-11-09T10:00:00Z" })
  s.emit("participant-calls", { participant: "p1", at: "2026-11-09T11:00:00Z" })
  s.emit("participant-calls", { participant: "p2", at: "2026-11-09T08:00:00Z" })
  expect(calls()).toEqual({ p1: "2026-11-09T11:00:00Z", p2: "2026-11-09T08:00:00Z" })
})

test("準備中でない参加者の知らせは、同じ id を重ねて持たない", async () => {
  const s = await connected()
  const ready = () => s.store.state.getState().participantReady
  expect(ready()).toEqual([])
  s.emit("participant-ready", { participant: "p1" })
  s.emit("participant-ready", { participant: "p1" })
  s.emit("participant-ready", { participant: "p2" })
  expect(ready()).toEqual(["p1", "p2"])
})

// 画面だけの口 1 つを試すホストクライアント: path（既定は無効にする口 api/screen-plugins/disable）に answer を返し（null ならつながらない）、頼まれた本文と読み直した数を残す。
// 常駐と同じく、JSON の本文でない書く頼みは 415 で断る（internal/server の sameOrigin）
function askingScreen(answer: { status: number; body: unknown } | null, path = "api/screen-plugins/disable") {
  const sent: unknown[] = []
  let reloads = 0
  const host = serverClient({
    fetch: async (url, init) => {
      if (url !== path) throw new Error(`unexpected ${url}`)
      if (new Headers(init?.headers).get("Content-Type") !== "application/json")
        return new Response("", { status: 415 })
      sent.push(JSON.parse(String(init?.body)))
      if (!answer) throw new TypeError("Failed to fetch")
      return new Response(JSON.stringify(answer.body), { status: answer.status })
    },
    events: () => ({ on: () => {}, onError: () => {}, close: () => {} }),
    focused: () => false,
    onFocus: () => () => {},
    visible: () => true,
    onVisible: () => () => {},
    importModule: async () => ({}),
    addStyle: () => {},
    reload: () => {
      reloads++
    },
    later: () => () => {},
    newKey: () => "k",
    carried: () => undefined,
    onLeave: () => {},
    onBeforeLeave: () => {},
    now: () => 0,
  })
  return { host, sent, reloads: () => reloads }
}

test("組み込めなかった追加プラグインを、理由と一緒に無効にすると頼み、全部できたら窓を読み直して disabled", async () => {
  const { host, sent, reloads } = askingScreen({ status: 200, body: { ok: true } })
  expect(
    await host.disableScreenPlugins([
      { name: "ex2", reason: "a" },
      { name: "ex3", reason: "b" },
    ]),
  ).toEqual({ state: "disabled" })
  expect(sent).toEqual([
    {
      plugins: [
        { id: "ex2", reason: "a" },
        { id: "ex3", reason: "b" },
      ],
    },
  ])
  expect(reloads()).toBe(1)
})

test("無効にできなかった物があれば、その id と理由で refused（読み直さない）。つながらなければ unreachable、常駐が断れば E405", async () => {
  const refused = askingScreen({ status: 200, body: { ok: false, id: "ex3", reason: "busy" } })
  expect(
    await refused.host.disableScreenPlugins([
      { name: "ex2", reason: "a" },
      { name: "ex3", reason: "b" },
    ]),
  ).toEqual({
    state: "refused",
    id: "ex3",
    reason: "busy",
  })
  expect(refused.reloads()).toBe(0)
  expect(await askingScreen(null).host.disableScreenPlugins([{ name: "ex2", reason: "a" }])).toEqual({
    state: "unreachable",
  })
  await expect(
    askingScreen({ status: 403, body: {} }).host.disableScreenPlugins([{ name: "ex2", reason: "a" }]),
  ).rejects.toMatchObject({
    code: "E405",
  })
})

test("読めない物のフォルダの直下の物を完全に消すと頼み、直下に無ければ not-inside。常駐が断るか、つながらなければ E407", async () => {
  const purged = askingScreen({ status: 200, body: { ok: true } }, "api/unreadable/purge")
  expect(await purged.host.purgeUnreadable("p1")).toBe(PURGED)
  expect(purged.sent).toEqual([{ id: "p1" }])
  expect(purged.reloads()).toBe(0)
  const away = askingScreen({ status: 200, body: { ok: false, reason: "not-inside" } }, "api/unreadable/purge")
  expect(await away.host.purgeUnreadable("p1")).toBe(NOT_INSIDE)
  for (const answer of [{ status: 403, body: {} }, null])
    await expect(askingScreen(answer, "api/unreadable/purge").host.purgeUnreadable("p1")).rejects.toMatchObject({
      code: "E407",
    })
})

test("無効にしたら移る物を数えてもらい、移る物の並びか、読めない物のフォルダが形に合わなければ BROKEN。常駐が断るか、つながらなければ E408", async () => {
  const moved = { id: "p1", kind: "page", holder: "b1", code: "W027", type: "ex2:flow" } as const
  const asked = askingScreen(
    { status: 200, body: { ok: true, moved: [moved], stops: ["ex3"] } },
    "api/unreadable/if-off",
  )
  expect(await asked.host.movedIfOff(["ex2"])).toEqual({ moved: [moved], stops: ["ex3"] })
  expect(asked.sent).toEqual([{ ids: ["ex2"] }])
  const broken = askingScreen({ status: 200, body: { ok: false, reason: "broken" } }, "api/unreadable/if-off")
  expect(await broken.host.movedIfOff(["ex2"])).toEqual({ moved: BROKEN, stops: [] })
  for (const answer of [{ status: 500, body: {} }, null])
    await expect(askingScreen(answer, "api/unreadable/if-off").host.movedIfOff(["ex2"])).rejects.toMatchObject({
      code: "E408",
    })
})

test("closeEvents は知らせのつながりを閉じる", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  await loading
  const before = server.closed()
  server.host.closeEvents()
  expect(server.closed()).toBe(before + 1)
})

// 版 version・データの形 dataVersion の常駐から読んで作った store
async function connectedTo(version: string, dataVersion: number) {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", build: { version, dataVersion } })
  const saved = await loading
  const store = newStore({
    books: [],
    saved: saved.saved,
    observe: (bulk, answered) => server.host.observe(bulk, answered),
  })
  const stop = server.host.connect(store)
  return { ...server, store, stop }
}

test("つなぎ直した常駐が同じ版なら、古い版の知らせを出さない", async () => {
  const s = await connectedTo("1.0.0", 7)
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.0", dataVersion: 7 } })
  await flush()
  expect(s.store.state.getState().staleBuild).toBeNull()
})

test("つなぎ直した常駐が版だけ違えば、古い版の知らせを出し、確かめられていないアクションは同じ版のときと同じく送り直す", async () => {
  const s = await connectedTo("1.0.0", 7)
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.1", dataVersion: 7 } })
  await flush()
  expect(s.store.state.getState().staleBuild).toEqual({
    from: { version: "1.0.0", dataVersion: 7 },
    to: { version: "1.0.1", dataVersion: 7 },
    reason: "version",
    dropped: 0,
  })
  expect(s.reads()).toBe(2)
  expect(s.performs().map(p => p.client)).toEqual(["c1", "c2"])
})

test("つなぎ直した常駐がデータの形も違えば、確かめられていないアクションを送らずに捨ててその数を知らせ、読み直さない（切れていると見せるのはやめる）", async () => {
  const s = await connectedTo("1.0.0", 7)
  place(s.store)
  await flush()
  s.fail()
  s.tick(OFFLINE_MS)
  expect(s.store.state.getState().offline).toBe(true)
  s.emit("hello", { client: "c2", build: { version: "1.0.1", dataVersion: 8 } })
  await flush()
  expect(s.store.state.getState().offline).toBe(false)
  expect(s.store.state.getState().staleBuild?.dropped).toBe(1)
  expect(s.reads()).toBe(1)
  expect(s.performs().map(p => p.client)).toEqual(["c1"])
  // 読み込み直すまで、新しいアクションは断り、アクションでない書き込みの頼みも送らない
  expect(place(s.store)).toMatchObject({ ok: false, kind: "stale-build" })
  expect(await s.host.disableScreenPlugins([{ name: "ex2", reason: "a" }])).toEqual({ state: "unreachable" })
  // 参加の頼みへの答えと画像を置く頼みも、ブックのデータを変えるので送らない（届かなかったのと同じに断る）
  await expect(s.host.answerMessage("m1", "approve")).rejects.toMatchObject({ code: "E415" })
  await expect(s.host.putAsset(new Blob([new Uint8Array([1])]))).rejects.toMatchObject({ code: "E417" })
  // アーカイブのインポートとバックアップのリストアも、同じに断る
  await expect(s.host.importArchive(new Blob([new Uint8Array([1])]), {}, false)).rejects.toMatchObject({ code: "E448" })
  await expect(s.host.restoreBackup("b1")).rejects.toMatchObject({ code: "E444" })
  // AI の変更を見た知らせも、常駐の AI 編集チケットを書き換えるので送らない
  s.host.reportAIEditTicket({ act: "a1", places: ["p1"], outcome: "seen" })
  await flush()
  expect(s.tickets()).toEqual([])
})

test("つなぎ直した常駐のデータがリストアされていれば、データの形が違うときと同じく、確かめられていないアクションを送らずに捨て、リストアされたと知らせる", async () => {
  const s = await connectedTo("1.0.0", 7)
  place(s.store)
  await flush()
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "1.0.0", dataVersion: 7, restored: "r1" } })
  await flush()
  expect(s.store.state.getState().staleBuild).toMatchObject({ reason: "restored", dropped: 1 })
  expect(s.performs().map(p => p.client)).toEqual(["c1"])
  expect(place(s.store)).toMatchObject({ ok: false, kind: "stale-build" })
})

test("つなぎ直した常駐が版もデータの形も同じで、配る画面の印だけ違えば、古い版の知らせを出し、アクションは捨てずに送り直す", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", build: { version: "dev", dataVersion: 7, web: "aaa" } })
  const saved = await loading
  const store = newStore({
    books: [],
    saved: saved.saved,
    observe: (bulk, answered) => server.host.observe(bulk, answered),
  })
  server.host.connect(store)
  place(store)
  await flush()
  server.fail()
  server.emit("hello", { client: "c2", build: { version: "dev", dataVersion: 7, web: "bbb" } })
  await flush()
  expect(store.state.getState().staleBuild).toEqual({
    from: { version: "dev", dataVersion: 7, web: "aaa" },
    to: { version: "dev", dataVersion: 7, web: "bbb" },
    reason: "screen",
    dropped: 0,
  })
  expect(server.performs().map(p => p.client)).toEqual(["c1", "c2"])
})

test("画面の印を片方の常駐しか持たなければ、画面の印は比べない", async () => {
  const s = await connectedTo("dev", 7)
  s.fail()
  s.emit("hello", { client: "c2", build: { version: "dev", dataVersion: 7, web: "bbb" } })
  await flush()
  expect(s.store.state.getState().staleBuild).toBeNull()
})

test("新しい版を確かめる頼みは JSON の本文で送り、答えの結果を返す", async () => {
  const status = { state: "newer", version: "1.0.0", latest: "1.0.1", checkedAt: "2026-11-22T00:00:00Z" }
  const { host, sent } = askingScreen({ status: 200, body: status }, "api/update/check")
  await host.checkUpdate()
  expect(sent).toEqual([{}])
})

test("版を上げる頼みは JSON の本文で送り、始めたかを返す。断られたら E429 を投げる", async () => {
  const { host, sent } = askingScreen({ status: 200, body: { ok: true } }, "api/update/run")
  expect(await host.runUpdate()).toBe(true)
  expect(sent).toEqual([{}])
  const refused = askingScreen({ status: 500, body: {} }, "api/update/run")
  await expect(refused.host.runUpdate()).rejects.toThrow("E429")
})

test("常駐が組んだこのホストの有効のプラグインと追加プラグインの版・インストール元を、つないだ store に入れる（常駐が組まなければ入れない）", async () => {
  const enabled = [
    { id: "@matomezu/base", version: "1.4.0" },
    { id: "ex1", version: "0.2.0" },
  ]
  const data = {
    ...dataOf([SAMPLE_BOOKS[0]!]),
    settings: null,
    plugins: [
      { id: "ex1", version: "0.2.0", title: "Example 1", description: "Says hello", ui: "api/plugins/ex1/ui.js" },
      {
        id: "ex2",
        version: "1.0.0-beta.1",
        title: "Example 2",
        disabled: true,
        origin: { kind: "npm", registry: "https://registry.npmjs.org/", name: "ex2" },
      },
    ],
    enabledPlugins: enabled,
  }
  const s = await connected(fakeServer(data))
  expect(s.store.state.getState().hostPlugins).toEqual({
    enabled,
    versions: { ex1: "0.2.0", ex2: "1.0.0-beta.1" },
    names: { ex1: { title: "Example 1", description: "Says hello" }, ex2: { title: "Example 2" } },
    origins: { ex2: { kind: "npm", registry: "https://registry.npmjs.org/", name: "ex2" } },
  })
  const none = await connected()
  expect(none.store.state.getState().hostPlugins).toBeNull()
})

test("ほかのホストの様子の知らせは store に入れ、頼みはその口に JSON の本文で送る", async () => {
  const s = await connected()
  const peers = {
    paired: [
      {
        hostId: "b".repeat(64),
        label: "win-lan",
        userLabel: "win-lan",
        state: "connected",
        addr: "192.168.11.20:7240",
        name: "win-lan",
      },
    ],
    found: [],
    requests: [],
    pairing: { phase: "waiting", addr: "192.168.11.20:7240", code: "482913" },
  }
  s.emit("host-peers", peers)
  expect(s.store.state.getState().hostPeers).toEqual(peers as never)
  const { host, sent } = askingScreen({ status: 200, body: { ok: true } }, "api/hosts/pair")
  await host.askHosts({ kind: "pair", addr: "192.168.11.20:7240", manual: true })
  expect(sent).toEqual([{ addr: "192.168.11.20:7240", manual: true }])
  const refused = askingScreen({ status: 409, body: {} }, "api/hosts/port")
  await expect(refused.host.askHosts({ kind: "repick-port" })).rejects.toThrow("E413")
  const notStopped = askingScreen({ status: 409, body: {} }, "api/hosts/wsl-proxy")
  await expect(notStopped.host.askHosts({ kind: "restart-wsl-proxy" })).rejects.toThrow("E413")
})

test("つながったあとで知らせが切れ、このブラウザの画面 cookie が取り消されていれば、窓を読み込み直す（開き方の案内になる）。ただ切れただけなら読み込み直さない", async () => {
  const s = await connected()
  s.fail()
  await flush()
  expect(s.reloads()).toBe(0)
  s.answer.cookie = () => false
  s.fail()
  await flush()
  expect(s.reloads()).toBe(1)
})

test("ビジターの窓（hello の役が visitor）は、役を名乗り、見ているもの・warning・ログを常駐に送らない（名乗りは送る）", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1", role: "visitor" })
  const saved = await loading
  expect(server.host.role()).toBe("visitor")
  const store = newStore({ books: [], saved: saved.saved, actor: VISITOR })
  server.host.connect(store)
  server.host.reportWarnings([
    { code: "W016" as const, plugin: "acme", params: { widget: "acme:w", target: "acme:x", slot: "top" } },
  ])
  server.answer.data = { pages: [], folders: [], settings: null }
  server.fail()
  server.emit("hello", { client: "c2", role: "visitor" })
  await flush()
  const urls = new Set(server.sent.map(x => x.url))
  expect(urls.has("api/hold")).toBe(true)
  for (const url of ["api/view", "api/warnings", "api/log", "api/perform"]) expect(urls.has(url)).toBe(false)
})

test("役を名乗らない hello の窓は、利用者の窓", async () => {
  const s = await connected()
  expect(s.host.role()).toBe("user")
})

// 承認待ちの AI 間メッセージ・許可の問い・自動の判定の断りの、1 件ずつ
const waiting = {
  "pending-messages": [
    { id: "m1", receiver: "r", senderRoom: "s", senderHost: "h", senderHostName: "H", body: "b", at: "2026-11-09" },
  ],
  "permission-asks": [{ id: "a1", participant: "p1", at: "2026-11-09" }],
  "tool-denials": [{ id: "d1", participant: "p1", at: "2026-11-09" }],
}
const waitingIn = (store: ReturnType<typeof newStore>) => {
  const { pendingMessages, permissionAsks, toolDenials } = store.state.getState()
  return { "pending-messages": pendingMessages, "permission-asks": permissionAsks, "tool-denials": toolDenials }
}

test("承認待ち・許可の問い・自動の判定の断りは、インスタンスとつなぐ前に届いても、つないだときに入る", async () => {
  const server = fakeServer()
  const loading = server.host.load()
  server.emit("hello", { client: "c1" })
  const { saved } = await loading
  for (const [name, list] of Object.entries(waiting)) server.emit(name, list)
  const store = newStore({ books: [], saved })
  server.host.connect(store)
  expect(waitingIn(store)).toEqual(waiting)
})

test("承認待ち・許可の問い・自動の判定の断りは、つなぎ直すと空になる", async () => {
  const s = await connected()
  for (const [name, list] of Object.entries(waiting)) s.emit(name, list)
  expect(waitingIn(s.store)).toEqual(waiting)
  s.fail()
  s.emit("hello", { client: "c2" })
  expect(waitingIn(s.store)).toEqual({ "pending-messages": [], "permission-asks": [], "tool-denials": [] })
})
