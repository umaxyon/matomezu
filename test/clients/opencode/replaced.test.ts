import { describe, expect, test } from "bun:test"
import { type Matomezu, type Processes, type SessionApi, talked } from "../../../clients/opencode/matomezu"
import { newReplaced, onArrived, onLeft, replacesOf } from "../../../clients/opencode/replaced"
import { type Route, watchRoutes } from "../../../clients/opencode/tui"

// 偽の子プロセス: 呼ばれた引数を残し、何も答えない
const fakeProcesses = () => {
  const runs: string[][] = []
  const p: Processes = {
    run: async (_m, args) => {
      runs.push(args)
      return { out: "" }
    },
    spawn: () => ({ exitCode: null, signalCode: null, kill() {} }),
  }
  return { p, runs }
}

// 偽の会話の口: モデルを呼んだ量（tokens.input）を答える
const fakeSession = (input: number) =>
  ({
    hook: async () => {},
    get: async () => ({ tokens: { input } }),
    update: async () => {},
    instructions: { entry: { put: async () => {}, remove: async () => {} } },
  }) as unknown as SessionApi

const m: Matomezu = { bin: "/x/matomezu" }
const say = async () => {}

describe("TUI の画面の移り", () => {
  const record = () => {
    const sent: string[] = []
    const seen = watchRoutes("T", {
      left: (d, dir) => sent.push(`left ${d.tui} ${d.from} ${dir ?? "-"}`),
      arrived: (d, dir) => sent.push(`arrived ${d.tui} ${d.sessionID} ${d.from} ${dir ?? "-"}`),
    })
    return { sent, seen }
  }
  const home: Route = { type: "home", location: { directory: "/w" } }
  const at = (sessionID: string): Route => ({ type: "session", sessionID })

  test("/new で会話を離れ、次の会話を開くと、離れた会話とそのあと開いた会話を渡す（同じ画面を何度読んでも 1 度）", () => {
    const { sent, seen } = record()
    for (const r of [at("A"), at("A"), home, home, at("B"), at("B")]) seen(r)
    expect(sent).toEqual(["left T A /w", "arrived T B A /w"])
  })

  test("会話から会話へ直に移ったとき・空の画面から始めたとき・離れた会話に戻ったときは、開いた会話を渡さない", () => {
    const { sent, seen } = record()
    for (const r of [home, at("A"), at("X"), home, at("X")]) seen(r)
    expect(sent).toEqual(["left T X /w"])
  })
})

describe("置き換えた会話", () => {
  test("TUI が開いた会話を先に知らせていれば、待たずに前の会話を答え、1 度で忘れる", async () => {
    const r = newReplaced()
    onLeft(r, { tui: "T", from: "A" })
    onArrived(r, { tui: "T", sessionID: "B", from: "A" })
    expect(await replacesOf(r, "B", 0)).toBe("A")
    expect(await replacesOf(r, "B", 0)).toBeUndefined()
  })

  test("離れた TUI があれば、開いた会話の知らせを待つ。来なければ置き換えではない", async () => {
    const r = newReplaced()
    onLeft(r, { tui: "T", from: "A" })
    const waiting = replacesOf(r, "B", 1000)
    onArrived(r, { tui: "T", sessionID: "B", from: "A" })
    expect(await waiting).toBe("A")
    onLeft(r, { tui: "T", from: "B" })
    expect(await replacesOf(r, "C", 10)).toBeUndefined()
    expect(r.waiters.size).toBe(0)
  })

  test("離れた TUI が無ければ待たない。離れてから長く経った TUI は数えない", async () => {
    const r = newReplaced()
    const start = Date.now()
    expect(await replacesOf(r, "B", 5000)).toBeUndefined()
    onLeft(r, { tui: "T", from: "A" }, start - 11 * 60_000)
    expect(await replacesOf(r, "B", 5000)).toBeUndefined()
    expect(Date.now() - start).toBeLessThan(1000)
  })

  test("新しい会話の最初のターンは --replaces で前の会話を添え、モデルを呼んだことのある会話（切り替えただけ）には添えない", async () => {
    const r = newReplaced()
    onArrived(r, { tui: "T", sessionID: "ses_new_1", from: "ses_old" })
    const fresh = fakeProcesses()
    await talked(fakeSession(0), m, say, { sessionID: "ses_new_1", prompt: { text: "hi" } }, fresh.p, r)
    expect(fresh.runs).toEqual([["opencode", "hook", "prompt", "--replaces=ses_old", "--joined=split"]])
    onArrived(r, { tui: "T", sessionID: "ses_used_1", from: "ses_old" })
    const used = fakeProcesses()
    await talked(fakeSession(1200), m, say, { sessionID: "ses_used_1", prompt: { text: "hi" } }, used.p, r)
    expect(used.runs).toEqual([["opencode", "hook", "prompt", "--joined=split"]])
    expect(r.arrivals.size).toBe(0)
  })
})
