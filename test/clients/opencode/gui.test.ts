import { expect, spyOn, test } from "bun:test"
import { CLEARABLE_KEEP } from "../../../clients/opencode/clearable"
import { NAMES, type Services, startClears } from "../../../clients/opencode/gui/clear"
import * as names from "../../../clients/opencode/names"
import { SHOWN_EVERY } from "../../../clients/opencode/offscreen"

const data = { sessionID: "old", request: "r1" }
const settle = () => new Promise(resolve => setTimeout(resolve, 5))

// アプリの窓 1 つ: タブ other と、クリアする会話のタブ old（active なら見ている）
function trial(active: boolean) {
  let tabs = [
    { id: "t-other", server: "s", sessionId: "other", active: !active },
    { id: "t-old", server: "s", sessionId: "old", active },
  ]
  const events = new Map<string, (event: { data: unknown; serverId: string }) => void>()
  const calls: { method: string; input: unknown; directory: string }[] = []
  const state = { busy: false, claim: "text", synthetic: true }
  const focus = (id: string) => {
    tabs = tabs.map(t => ({ ...t, active: t.id === id }))
  }
  const services: Services = {
    Server: {
      async RequestAsync(method, path, body, { directory }) {
        calls.push({ method: `${method} ${path}`, input: body, directory })
        if (path === "/api/session/old")
          return { ok: true, json: { data: { location: { directory: "/w" }, agent: "a" } } }
        if (path === "/api/session") return { ok: true, json: { data: { id: "new" } } }
        return { ok: state.synthetic }
      },
      async RpcAsync(_id, method, input, { directory }) {
        calls.push({ method, input, directory })
        return { ok: true, json: { output: { text: state.claim } } }
      },
      OnEvent: (prefix, options) => ({
        Connect(fn) {
          expect(options).toEqual({ server: "*" })
          events.set(prefix, fn)
        },
      }),
    },
    Sessions: { Get: (id, server) => (server === "s" && id !== "sub" ? { directory: "/w", busy: state.busy } : null) },
    Tabs: {
      List: () => tabs,
      Open({ sessionId, server, focus: front }) {
        tabs = [...tabs, { id: "t-new", server, sessionId, active: false }]
        if (front) focus("t-new")
        return "t-new"
      },
      Focus: focus,
      Close(id) {
        tabs = tabs.filter(t => t.id !== id)
      },
      Changed: { Connect() {} },
    },
  }
  startClears(services)
  const emit = async (event: string) => {
    events.get(`rpc.matomezu.${event}`)?.({ data, serverId: "s" })
    await settle()
  }
  const shown = () => tabs.map(t => (t.active ? `[${t.sessionId}]` : t.sessionId)).join(" ")
  return { state, calls, emit, shown, methods: () => calls.map(c => c.method) }
}

test("アプリの中の名前は、サーバーのプラグインの物と同じ", () => {
  for (const [key, name] of Object.entries(NAMES)) expect((names as Record<string, unknown>)[key]).toBe(name)
})

test("開いている会話を知らせ、クリアの知らせで新しい会話のタブを開き、参加が移ってから前のタブを閉じる", async () => {
  const t = trial(true)
  expect(t.calls).toEqual([{ method: "clearable", input: { sessions: ["other", "old"] }, directory: "/w" }])
  await t.emit("clear")
  expect(t.shown()).toBe("other old [new]")
  expect(t.calls.at(-1)?.input).toMatchObject({
    text: "text",
    metadata: { matomezu: "wake", from: "old", request: "r1" },
  })
  await t.emit("moved")
  expect(t.shown()).toBe("other [new]")
})

test("裏のタブの会話は、見ている画面を変えずに移す", async () => {
  const t = trial(false)
  await t.emit("clear")
  await t.emit("moved")
  expect(t.shown()).toBe("[other] new")
})

test("引き受けたあとで入力できなければ、前の会話に戻して失敗を知らせる", async () => {
  const t = trial(true)
  t.state.synthetic = false
  await t.emit("clear")
  expect(t.shown()).toBe("other [old]")
  expect(t.methods().at(-1)).toBe("clearFailed")
  await t.emit("moved")
  expect(t.shown()).toBe("other [old]")
})

test("ほかの画面が引き受けた頼みでは、何も開かず閉じない", async () => {
  const t = trial(true)
  t.state.claim = ""
  await t.emit("clear")
  await t.emit("moved")
  expect(t.shown()).toBe("other [old]")
  expect(t.methods()).toEqual(["clearable", "claimClear"])
})

test("会話を知らせ直す間隔は TUI と同じで、クリアできるとする長さはその 2 回分より長い", () => {
  const every = spyOn(globalThis, "setInterval")
  try {
    trial(true)
    expect(every.mock.calls.map(c => c[1])).toEqual([SHOWN_EVERY])
  } finally {
    every.mockRestore()
  }
  expect(CLEARABLE_KEEP).toBeGreaterThan(2 * SHOWN_EVERY)
})
