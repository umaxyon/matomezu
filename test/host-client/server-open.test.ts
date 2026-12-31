// 常駐とつなぐホストクライアント（server.ts）: 常駐から読む: 知らせにつなぐ・断り、置いてあるブックと設定、追加プラグイン、読み直し（open.ts）

import { expect, test } from "bun:test"
import { rawBooksOf } from "../../web/src/core/folders-unreadable"
import type { Unfinished } from "../../web/src/core/unfinished"
import type { HostClient, Loaded } from "../../web/src/host-client/client"
import { openClient } from "../../web/src/host-client/open"
import { NoServer, serverClient, TOO_MANY_WINDOWS_RETRY_MS, TooManyWindows } from "../../web/src/host-client/server"
import { SAMPLE_BOOKS } from "../sample-books"
import { connected, dataOf, fakeServer, quietNet } from "./fake-server"

test("知らせにつながらなければ NoServer", async () => {
  const s = fakeServer()
  const loading = s.host.load()
  s.fail()
  await expect(loading).rejects.toBeInstanceOf(NoServer)
})

test("画面 cookie を持たないブラウザは、読めずに、画面 cookie が要ると分かる E402 になる（ほかの断りは NoServer）", async () => {
  const s = fakeServer()
  s.answer.read = () => 403
  s.answer.data = "cookie-required"
  const loading = s.host.load()
  s.fail()
  await expect(loading).rejects.toMatchObject({ code: "E402" })
  s.answer.data = "forbidden"
  const again = s.host.load()
  s.fail()
  await expect(again).rejects.toBeInstanceOf(NoServer)
})

test("常駐が答えない間、openClient は画面に何も描かずに読み直し、答えたら開く", async () => {
  const before = document.body.innerHTML
  const loaded = { books: [] } as unknown as Loaded
  let calls = 0
  const host = {
    load: async () => {
      calls++
      if (calls === 1) {
        expect(document.body.innerHTML).toBe(before)
        throw new NoServer()
      }
      return loaded
    },
  } as unknown as HostClient
  const opened = await openClient(() => host)
  expect(calls).toBe(2)
  expect(opened).toEqual({ state: "opened", client: host, loaded })
  expect(document.body.innerHTML).toBe(before)
})

test("同じブラウザのビジターの窓が多すぎると知らされたら、つながりを閉じ、常駐を読まずに TooManyWindows になる", async () => {
  const s = fakeServer()
  const loading = s.host.load()
  s.emit("too-many-windows", {})
  await expect(loading).rejects.toBeInstanceOf(TooManyWindows)
  expect(s.closed()).toBe(1)
  expect(s.dataUrls()).toEqual([])
})

test("開いている窓がつなぎ直しで多すぎると知らされたら、間をあけてつなぎ直す", async () => {
  const s = fakeServer()
  await connected(s)
  const before = s.opened()
  s.emit("too-many-windows", {})
  expect(s.opened()).toBe(before)
  s.tick(TOO_MANY_WINDOWS_RETRY_MS)
  expect(s.opened()).toBe(before + 1)
})

test("常駐がこのブラウザを知らない（E402）なら、openClient は読まずに unknown-browser を返し、画面には何も描かない", async () => {
  const s = fakeServer()
  s.answer.read = () => 403
  s.answer.data = "cookie-required"
  const before = document.body.innerHTML
  const opening = openClient(() => s.host)
  s.fail()
  expect(await opening).toEqual({ state: "unknown-browser" })
  expect(document.body.innerHTML).toBe(before)
})

test("読むと、置いてあるブックと設定を返す", async () => {
  const s = fakeServer({ ...dataOf([SAMPLE_BOOKS[0]!]), settings: { lang: "en" } })
  const loading = s.host.load()
  s.emit("hello", { client: "c1" })
  const loaded = await loading
  expect(rawBooksOf(loaded.saved.pages, loaded.saved.folders)).toEqual([SAMPLE_BOOKS[0]])
  expect({ ...loaded, saved: undefined }).toEqual({
    saved: undefined,
    settings: { lang: "en" },
    plugins: [],
    failed: [],
    disabled: [],
    closures: {},
  })
})

test("常駐が足した追加プラグインは、見た目の JS を読んで default で出したものを返し、CSS を読む。読み込めない物と、default で同じ id のプラグインを出さない物は外して理由を返す", async () => {
  const styles: string[] = []
  const imported: string[] = []
  const listeners = new Map<string, (data: string) => void>()
  const host = serverClient(
    quietNet({
      fetch: async () =>
        new Response(
          JSON.stringify({
            pages: [],
            folders: [],
            settings: null,
            plugins: [
              { id: "a", version: "1.0.0", title: "a", ui: "api/plugins/a/ui.js", css: "api/plugins/a/ui.css" },
              { id: "b", version: "1.0.0", title: "b", ui: "api/plugins/b/ui.js" },
              { id: "c", version: "1.0.0", title: "c", ui: "api/plugins/c/ui.js", css: "api/plugins/c/ui.css" },
              { id: "d", version: "1.0.0", title: "d", ui: "api/plugins/d/ui.js", css: "api/plugins/d/ui.css" },
            ],
          }),
        ),
      events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
      importModule: async url => {
        imported.push(url)
        if (url === "api/plugins/c/ui.js") throw new Error("broken")
        // b は default を出さず、d は manifest と違う id を出す
        if (url === "api/plugins/b/ui.js") return {}
        if (url === "api/plugins/d/ui.js") return { default: { id: "other" } }
        return { default: { id: "a" } }
      },
      addStyle: url => styles.push(url),
    }),
  )
  const loading = host.load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  const loaded = await loading
  // 読み込めない c と、default で同じ id のプラグインを出さない b・d は外して理由を返し、ほかは読む（外した物の CSS は足さない）
  expect(loaded.plugins).toEqual([{ id: "a" }])
  expect(loaded.failed).toMatchObject([
    { id: "b", error: { code: "E316" } },
    { id: "c", error: { message: "broken" } },
    { id: "d", error: { code: "E316" } },
  ])
  expect(imported).toEqual(["api/plugins/a/ui.js", "api/plugins/b/ui.js", "api/plugins/c/ui.js", "api/plugins/d/ui.js"])
  expect(styles).toEqual(["api/plugins/a/ui.css"])
})

test("追加プラグインが変わったと届いたら、画面を読み直す", async () => {
  const { emit, reloads } = await connected()
  expect(reloads()).toBe(0)
  emit("plugins", { version: 1 })
  expect(reloads()).toBe(1)
})

test("機能台帳が変わって読めない物が移った・戻ったと届いたら、その知らせを運んで読み直す。この窓が設定で無効にして移した物は運ばない", async () => {
  const { emit, carries } = await connected()
  const moved = [{ code: "W027", type: "ex2:flow", count: 2 }]
  emit("plugins", { version: 1 })
  emit("plugins", { version: 2, moved, returned: 1 })
  emit("plugins", { version: 3, moved, by: "c1" })
  emit("plugins", { version: 4, moved, returned: 1, by: "c1" })
  emit("plugins", { version: 5, moved, by: "c2" })
  expect(carries().map(c => (c === undefined ? c : JSON.parse(c)))).toEqual([
    undefined,
    { notice: { moved, returned: 1 } },
    undefined,
    { notice: { moved: [], returned: 1 } },
    { notice: { moved, returned: 0 } },
  ])
})

test("どの読み直しも、書きかけ置き場の書きかけを運ぶ（持ち主のプラグインが無い物と、向け先のページ・ブック・レコードが無くなった物は運ばない）", async () => {
  const { store, emit, carries, host } = await connected()
  const { pages, books } = store.state.getState()
  const page = Object.keys(pages)[0] ?? ""
  const book = Object.keys(books)[0] ?? ""
  const owner = "@matomezu/base"
  const hold = (on: Unfinished["on"], text: string, plugin = owner) =>
    store.holdUnfinished({ plugin, ...(on ? { on } : {}), form: text, text })
  hold({ page }, "ページ")
  hold({ book }, "ブック")
  hold(undefined, "向け先なし")
  hold({ page: "gone" }, "消えたページ")
  hold({ book: "gone" }, "消えたブック")
  hold({ record: { kind: "@matomezu/base:mail", id: "gone" } }, "消えたレコード")
  hold(undefined, "無いプラグイン", "@ex/gone")
  emit("plugins", { version: 1 })
  host.reload()
  const texts = carries().map(c =>
    c === undefined ? [] : JSON.parse(c).unfinished.map((u: { text: string }) => u.text),
  )
  expect(page).not.toBe("")
  expect(book).not.toBe("")
  expect(texts).toEqual([
    ["ページ", "ブック", "向け先なし"],
    ["ページ", "ブック", "向け先なし"],
  ])
})

test("利用者が窓を離れるときも書きかけを運び、matomezu が読み直したあとに離れるときは運ばない（もう運んだ）", async () => {
  const { store, host, leave } = await connected()
  expect(leave()).toBeUndefined()
  store.holdUnfinished({ plugin: "@matomezu/base", form: "letter", text: "書きかけ" })
  expect(JSON.parse(leave() ?? "{}").unfinished.map((u: { text: string }) => u.text)).toEqual(["書きかけ"])
  host.reload()
  expect(leave()).toBeUndefined()
})

test("会話の横の画面は、追加プラグインの JS と CSS を読まずに名乗りだけで開く", async () => {
  const styles: string[] = []
  const listeners = new Map<string, (data: string) => void>()
  const net = quietNet({
    fetch: async () =>
      Response.json({
        pages: [],
        folders: [],
        settings: null,
        plugins: [{ id: "a", version: "1.0.0", title: "a", ui: "a.js", css: "a.css" }],
      }),
    events: () => ({ on: (name, l) => listeners.set(name, l), onError: () => {}, close: () => {} }),
    addStyle: url => styles.push(url),
  })
  delete net.importModule
  const loading = serverClient(net).load()
  listeners.get("hello")?.(JSON.stringify({ client: "c1" }))
  expect(await loading).toMatchObject({ plugins: [{ id: "a", ui: {} }], failed: [], disabled: ["a"] })
  expect(styles).toEqual([])
})
