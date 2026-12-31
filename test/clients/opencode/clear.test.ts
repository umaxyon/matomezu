import { expect, test } from "bun:test"
import { newClears } from "../../../clients/opencode/clear"
import { CLAIM_METHOD, CLEAR_EVENT, type ClearData, FAILED_METHOD, SHOWN_METHOD } from "../../../clients/opencode/names"
import { clearShown, type Route, tellShown } from "../../../clients/opencode/tui"

const old = "old"
const text = "matomezu: clear\nnext"
const row = JSON.stringify({ session: old, mode: "clear", text })

function trial() {
  const results: string[] = []
  const clears = newClears((id, result) => results.push(`${id} ${result}`))
  const offers: ClearData[] = []
  const events: string[] = []
  clears.ready(old, async (event, data) => {
    events.push(`${event} ${data.request === offers[0]?.request}`)
    if (event === CLEAR_EVENT) offers.push(data)
  })
  clears.receive(row)
  clears.receive(row)
  const offered = offers[0]!
  let route: Route = { type: "session", sessionID: old }
  const moves: Route[] = []
  const inputs: { sessionID: string; text: string; metadata: Record<string, string> }[] = []
  const asked: { method: string; directory?: string }[] = []
  const here = { location: { directory: "/work" }, model: { providerID: "local", id: "test" }, agent: "build" }
  const router = {
    current: () => route,
    navigate(r: Route) {
      route = r
      moves.push(r)
    },
  }
  const client = {
    session: {
      get: async () => here,
      active: async () => ({}),
      create: async (input: unknown) => {
        expect(input).toEqual(here)
        return { id: "new" }
      },
      synthetic: async (input: (typeof inputs)[number]) => {
        inputs.push(input)
      },
    },
    rpc: {
      async call({ method, location }: { method: string; location?: { directory: string } }) {
        asked.push({ method, directory: location?.directory })
        if (method === SHOWN_METHOD) return {}
        if (method === CLAIM_METHOD) return { output: { text: clears.claim(offered) } }
        expect(method).toBe(FAILED_METHOD)
        clears.failed(offered)
        return {}
      },
    },
    event: { async *subscribe() {} },
  }
  const run = (running = new Set<string>()) =>
    clearShown({ client, ui: { router, toast: { show() {} } } }, running, offered)
  return { run, client, router, moves, inputs, offers, clears, results, offered, asked, events }
}

test("同じ会話を表示する端末が複数あっても、同じ場所に新会話を一つだけ作り、最初の入力だけが旧会話を引き継ぐ", async () => {
  const t = trial()
  await Promise.all([t.run(), t.run()])
  expect(t.offers).toHaveLength(1)
  expect(t.inputs).toHaveLength(1)
  const input = t.inputs[0]!
  expect(input).toMatchObject({ sessionID: "new", text, metadata: { matomezu: "wake" } })
  expect(t.clears.handoff(input.metadata, "other")).toBeUndefined()
  const move = t.clears.handoff(input.metadata, text)
  expect(move?.from).toBe(old)
  move?.done(true)
  expect(t.events).toEqual(["clear false", "moved true"])
  expect(t.clears.handoff(input.metadata, text)).toBeUndefined()
  expect(t.results).toEqual(["old ready"])
})
test("実行中と別の画面は引き受けず、作成中に移った画面は戻さない", async () => {
  const t = trial()
  await t.run(new Set([old]))
  t.router.navigate({ type: "home" })
  await t.run()
  t.router.navigate({ type: "session", sessionID: old })
  t.client.session.create = async () => {
    t.router.navigate({ type: "session", sessionID: "another" })
    return { id: "new" }
  }
  await t.run()
  expect(t.router.current().sessionID).toBe("another")
  expect(t.inputs).toHaveLength(0)
  expect(t.results).toEqual(["old ready", "old failed"])
})
test("入力できなかったときは元の会話に戻し、失敗を一度だけ報告する", async () => {
  const t = trial()
  t.client.session.synthetic = async () => {
    throw new Error("failed")
  }
  await t.run()
  t.clears.failed(t.offered)
  expect(t.moves.map(r => r.sessionID)).toEqual(["new", old])
  expect(t.results).toEqual(["old ready", "old failed"])
})
test("引き受け・失敗・出している会話の知らせを、その会話のフォルダのプラグインに渡す", async () => {
  const t = trial()
  t.client.session.synthetic = async () => {
    throw new Error("failed")
  }
  await t.run()
  await tellShown({ client: t.client }, old)
  expect(t.asked).toEqual([
    { method: CLAIM_METHOD, directory: "/work" },
    { method: FAILED_METHOD, directory: "/work" },
    { method: SHOWN_METHOD, directory: "/work" },
  ])
})
test("会話のフォルダを聞く間に利用者が移ったら、引き受けない", async () => {
  const t = trial()
  const get = t.client.session.get
  t.client.session.get = async () => {
    t.router.navigate({ type: "home" })
    return get()
  }
  await t.run()
  expect(t.asked).toEqual([])
  expect(t.results).toEqual(["old ready"])
})
