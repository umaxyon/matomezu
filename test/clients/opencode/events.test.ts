import { expect, test } from "bun:test"
import plugin, { type Route, watchEvents } from "../../../clients/opencode/tui"

type Event = { type: string; data?: unknown }
type Stream = { events: Event[]; active?: () => Promise<Record<string, unknown>>; ends?: "failing" | "closed" }

const CONNECTED = { type: "server.connected" }
const started = (sessionID: string) => ({ type: "session.execution.started", data: { sessionID } })
const succeeded = (sessionID: string) => ({ type: "session.execution.succeeded", data: { sessionID } })

// fakeClient は、購読のたびに streams を順に 1 つずつ流すクライアント。ends の付いた物は、流し終えると切れる
function fakeClient(streams: Stream[]) {
  let subscribed = 0
  const client = {
    session: { active: async () => (await streams[subscribed - 1]?.active?.()) ?? {} },
    event: {
      async *subscribe({ signal }: { signal: AbortSignal }) {
        const stream = streams[subscribed++]
        yield CONNECTED
        yield* stream?.events ?? []
        if (stream?.ends === "failing") throw new Error("ECONNRESET")
        if (stream?.ends === "closed" || signal.aborted) return
        await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }))
      },
    },
  }
  return { client, subscribed: () => subscribed }
}

// follow は、streams の最後のイベント "last" が来るまで受け、受けた種類と、そのときの実行中の会話を答える
async function follow(streams: Stream[]) {
  const c = fakeClient(streams)
  const stop = new AbortController()
  const running = new Set<string>()
  const got: string[] = []
  let left: string[] = []
  const on = (event: Event) => {
    if (event.type !== CONNECTED.type) got.push(event.type)
    if (event.type !== "last") return
    left = [...running]
    stop.abort()
  }
  await watchEvents(c, running, on, stop.signal, { resubscribe: 0, running: 20 })
  return { got, running: left, subscribed: c.subscribed() }
}

test("the TUI subscribes again after the events fail or end, until it is closed", async () => {
  const r = await follow([
    { events: [{ type: "one" }], ends: "failing" },
    { events: [{ type: "two" }], ends: "closed" },
    { events: [{ type: "last" }] },
  ])
  expect(r).toEqual({ got: ["one", "two", "last"], running: [], subscribed: 3 })
})

// 切れている間に始まった会話と終わった会話は、つながったときに読み直し、読んだあとに来たイベントを当てる
test("the TUI reads the running conversations when it is connected again", async () => {
  const r = await follow([
    { events: [started("ses_ended"), started("ses_still")], ends: "failing" },
    {
      active: async () => ({ ses_still: {}, ses_started: {}, ses_just_ended: {} }),
      events: [succeeded("ses_just_ended"), { type: "last" }],
    },
  ])
  expect(r.running).toEqual(["ses_still", "ses_started"])
})

test("the TUI goes on with the running conversations it knows when it cannot read them", async () => {
  const active = () => Promise.reject(new Error("no answer"))
  const r = await follow([
    { events: [started("ses_busy")], ends: "failing" },
    { active, events: [{ type: "last" }] },
  ])
  expect(r.running).toEqual(["ses_busy"])
})

test("the TUI goes on receiving events when the running conversations are never answered", async () => {
  const active = () => new Promise<never>(() => {})
  const r = await follow([
    { events: [started("ses_busy")], ends: "failing" },
    { active, events: [{ type: "last" }] },
  ])
  expect(r).toEqual({ got: ["session.execution.started", "last"], running: ["ses_busy"], subscribed: 2 })
})

// opencode は、サーバーの場所が変わるとクライアントを替えることがある
test("the TUI subscribes again with the client of that time", async () => {
  const [before, after] = [fakeClient([{ events: [], ends: "failing" }]), fakeClient([{ events: [{ type: "last" }] }])]
  const api = { client: before.client }
  const stop = new AbortController()
  const on = (event: Event) => {
    api.client = after.client
    if (event.type === "last") stop.abort()
  }
  await watchEvents(api, new Set(), on, stop.signal, { resubscribe: 0, running: 20 })
  expect([before.subscribed(), after.subscribed()]).toEqual([1, 1])
})

test("a message after the connection was lost is shown in the TUI", async () => {
  const message = (text: string) => ({
    type: "rpc.matomezu.message",
    data: { sessionID: "ses_here", message: text },
  })
  const { client } = fakeClient([{ events: [message("before")], ends: "failing" }, { events: [message("after")] }])
  const toasts: string[] = []
  const both = Promise.withResolvers<void>()
  const stop = await plugin.setup({
    client: {
      session: {
        ...client.session,
        get: async () => ({ location: { directory: "/work" } }),
        create: async () => ({ id: "ses_new" }),
        synthetic: async () => {},
      },
      event: client.event,
      rpc: { call: async () => ({}) },
    },
    ui: {
      router: { current: (): Route => ({ type: "session", sessionID: "ses_here" }), navigate() {} },
      toast: {
        show({ message }) {
          if (toasts.push(message) === 2) both.resolve()
        },
      },
    },
  })
  try {
    await both.promise
  } finally {
    stop()
  }
  expect(toasts).toEqual(["before", "after"])
})
