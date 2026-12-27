// 内蔵ブラウザの窓のタブの鍵と、利用者が押した時の番号（host-client/pane.ts）と、それを添えて送る列（send-queue.ts）
import { expect, test } from "bun:test"
import type { Net } from "../../web/src/host-client/net"
import { enterPane, PANE_INPUT_HEADER, type PaneTab, type PaneWindow } from "../../web/src/host-client/pane"
import { createSendQueue } from "../../web/src/host-client/send-queue"
import { serverRequests } from "../../web/src/host-client/server-requests"
import { PaneStateSchema } from "../../web/src/host-client/server-schemas"

const KEY = "Matomezu-Pane-Key"

function fakeWindow(over: { grant?: string; kept?: string; registers?: boolean } = {}) {
  const log: string[] = []
  let press = () => {}
  let type = () => {}
  let key = () => {}
  let focus: unknown = "body"
  const win: PaneWindow = {
    grant: () => over.grant,
    kept: () => over.kept,
    keep: key => log.push(`keep ${key}`),
    clearCarried: () => log.push("clear"),
    newKey: () => "new-key",
    register: async (grant, headers) => {
      log.push(`register ${grant} ${headers[KEY]}`)
      return over.registers ?? true
    },
    onPress: l => {
      press = l
    },
    onKey: l => {
      key = l
    },
    onInput: l => {
      type = l
    },
    focused: () => focus,
    blur: () => log.push("blur"),
  }
  return {
    win,
    log,
    press: () => press(),
    type: () => type(),
    key: () => key(),
    focusOn: (at: string) => {
      focus = at
    },
  }
}
const entered = async (w: ReturnType<typeof fakeWindow>) => (await enterPane(w.win)) as PaneTab

test("渡し状で開いた文書は、前の文書が残した物を消してから新しい鍵を登録し、読み直しは置いた鍵を使う", async () => {
  const opened = fakeWindow({ grant: "g", kept: "old" })
  expect((await entered(opened)).headers()[KEY]).toBe("new-key")
  expect(opened.log).toEqual(["clear", "register g new-key", "keep new-key"])
  const reloaded = fakeWindow({ grant: "", kept: "old" })
  expect((await entered(reloaded)).headers()[KEY]).toBe("old")
  expect(reloaded.log).toEqual([])
})

test("鍵を持てないタブは no-key、内蔵ブラウザでない窓は usual", async () => {
  expect(await enterPane(fakeWindow({ grant: "" }).win)).toBe("no-key")
  expect(await enterPane(fakeWindow({ grant: "g", registers: false }).win)).toBe("no-key")
  expect(await enterPane(fakeWindow().win)).toBe("usual")
})

test("番号は、AI がツールを動かしていない間に押した時だけ取る", async () => {
  const w = fakeWindow({ grant: "g" })
  const tab = await entered(w)
  expect(tab.input()).toBe("") // まだ押していない
  w.press()
  expect(tab.input()).toBe("unsendable") // まだ様子を知らない
  tab.told({ live: true, input: "1" })
  expect(tab.input()).toBe("unsendable")
  w.press()
  expect(tab.headers()[PANE_INPUT_HEADER]).toBe("1")
  tab.told({ live: true, input: "2", running: true })
  tab.told({ live: true, input: "3" })
  expect(tab.input()).toBe("1") // 押し直すまで、前の番号のまま
  tab.told({ live: true, input: "4", running: true })
  w.press()
  expect(tab.input()).toBe("unsendable")
  tab.told({ live: false })
  w.press()
  expect(tab.input()).toBe("unsendable")
})

test("押した事は、AI がツールを動かすまで通る。キーだけの操作は番号を取らないが、通らないと分かる", async () => {
  const w = fakeWindow({ kept: "k" })
  const tab = await entered(w)
  tab.told({ live: true, input: "1" })
  expect(tab.press()).toBe("none")
  w.key()
  expect(tab.press()).toBe("stale")
  w.press()
  expect(tab.press()).toBe("taken")
  w.key()
  expect(tab.press()).toBe("taken")
  tab.told({ live: true, input: "2", running: true, types: true })
  expect(tab.sending()).toBe("typing")
  expect(tab.press()).toBe("stale")
  w.type()
  // ツールの終わりに窓が自分で焦点を外す間は、利用者の物でないと分かる
  w.win.blur = () => {
    w.log.push(tab.press())
  }
  tab.told({ live: true, input: "3" })
  expect(w.log).toEqual(["undone"])
  expect(tab.press()).toBe("stale")
})

test("常駐の知らせから、字を入れうるツールが動いていると分かる", async () => {
  const tab = await entered(fakeWindow({ kept: "k" }))
  const tell = (json: string) => tab.told(PaneStateSchema.parse(JSON.parse(json)))
  tell('{"live":true,"input":"1","running":true}')
  expect(tab.sending()).toBe("busy")
  tell('{"live":true,"input":"2","running":true,"types":true}')
  expect(tab.sending()).toBe("typing")
})

test("AI が字を入れうるツールで、焦点を移したか打ち込んだときだけ、ツールの終わりに焦点を外す", async () => {
  const w = fakeWindow({ kept: "k" })
  const tab = await entered(w)
  const tool = (during: () => void, types = true) => {
    tab.told({ live: true, input: "a", running: true, types })
    during()
    tab.told({ live: true, input: "b" })
    return w.log.splice(0)
  }
  expect(tool(() => {})).toEqual([])
  expect(tool(() => w.focusOn("button"))).toEqual(["blur"])
  expect(tool(() => w.type())).toEqual(["blur"])
  expect(tool(() => w.type(), false)).toEqual([])
})

test("アクションは、遅れて送り直しても、押した時の番号を添える。窓が自分で行った物が断られても知らせない", async () => {
  let input = "1"
  let status: number | null = null
  const sent: (string | null)[] = []
  const toasts: unknown[] = []
  let retry = () => {}
  const queue = createSendQueue({
    net: {
      fetch: async (_: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get(PANE_INPUT_HEADER))
        if (status === null) throw new TypeError("Failed to fetch")
        return new Response("", { status })
      },
      later: (run: () => void) => {
        retry = run
        return () => {}
      },
      newKey: () => "k",
      pane: { input: () => input },
    },
    client: () => "c",
    online: () => true,
    onlineWithin: () => true,
    link: () => 1,
    instance: () => ({ actions: { showToast: (t: unknown) => toasts.push(t) } }),
    show: () => {},
    visitor: () => true,
    formStale: () => false,
  } as unknown as Parameters<typeof createSendQueue>[0])
  const settled = () => new Promise(r => setTimeout(r, 0))
  const pressed = queue.add([{ action: "a", args: {} }] as never, true)
  await settled()
  expect(queue.unconfirmed()[0]?.input).toBe("1")
  input = "2"
  status = 403
  retry()
  expect(await pressed).toMatchObject({ ok: false })
  expect(sent).toEqual(["1", "1"])
  expect(toasts).toHaveLength(1)
  input = ""
  expect(await queue.add([{ action: "b", args: {} }] as never, false)).toMatchObject({ ok: false })
  expect(toasts).toHaveLength(1)
  input = "unsendable" // 送れない時に利用者が押した物は、断られたら知らせる
  expect(await queue.add([{ action: "c", args: {} }] as never, false)).toMatchObject({ ok: false })
  expect(toasts).toHaveLength(2)
})

test("ふだんのブラウザで開くのを常駐に頼み、断られるか、開けないか、つながらなければ投げる", async () => {
  const asked: string[] = []
  const answers = [
    Response.json({ ok: true }),
    Response.json({ ok: false, reason: "no-browser" }),
    new Response("no", { status: 403 }),
  ]
  const net = {
    fetch: async (path: string) => {
      asked.push(path)
      return answers.shift() ?? Promise.reject(new Error("offline"))
    },
  } as unknown as Net
  const { openUsualBrowser } = serverRequests(net, {} as never)
  await openUsualBrowser()
  for (let i = 0; i < 3; i++) await expect(openUsualBrowser()).rejects.toMatchObject({ code: "E471" })
  expect(asked).toEqual(Array(4).fill("api/pane/open"))
})
