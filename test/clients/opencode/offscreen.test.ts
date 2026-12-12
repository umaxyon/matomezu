import { expect, test } from "bun:test"
import { type Processes, sendOffscreen, startOffscreen } from "../../../clients/opencode/matomezu"
import {
  newSeen,
  OFFSCREEN_AFTER,
  offscreenOf,
  onActive,
  onShown,
  SHOWN_EVERY,
} from "../../../clients/opencode/offscreen"
import { watchRunning, watchShown } from "../../../clients/opencode/tui"

// 一度 TUI に出て、TUI にもターンにも OFFSCREEN_AFTER 見なかった会話だけが出ていない。一度も TUI に出ていない会話は入らない
test("a conversation is offscreen once shown and then neither shown nor active for a while", () => {
  const s = newSeen()
  onShown(s, "ses_b", 0)
  onShown(s, "ses_a", 0)
  onActive(s, "ses_web", 0) // web から使う会話
  onShown(s, "ses_busy", 0)
  onActive(s, "ses_busy", 20_000) // TUI を離れたが、ターンが動いている
  expect(offscreenOf(s, OFFSCREEN_AFTER)).toEqual([])
  expect(offscreenOf(s, OFFSCREEN_AFTER + 1)).toEqual(["ses_a", "ses_b"])
  onShown(s, "ses_a", 40_000)
  expect(offscreenOf(s, 50_001)).toEqual(["ses_b", "ses_busy"])
})

// 出していない画面では渡さず、同じ会話は SHOWN_EVERY ごとに、ほかの会話へ移ったらすぐ渡す
test("the TUI tells the conversation it shows when it changes and every SHOWN_EVERY", () => {
  const told: string[] = []
  const seen = watchShown(id => told.push(id))
  seen({ type: "home" }, [], 0)
  seen({ type: "session", sessionID: "ses_1" }, [], 0)
  seen({ type: "session", sessionID: "ses_1" }, [], SHOWN_EVERY - 1)
  seen({ type: "session", sessionID: "ses_2" }, [], SHOWN_EVERY - 1)
  seen({ type: "session", sessionID: "ses_2" }, [], 2 * SHOWN_EVERY - 1)
  expect(told).toEqual(["ses_1", "ses_2", "ses_2"])
})

// 実行中の会話は、出していなくても渡す（ほかの会話へ移っても、ターンの途中の会話は寝かせない）。実行が終われば渡さない
test("the TUI also tells the conversations that are running", () => {
  const running = new Set<string>()
  const ran = watchRunning(running)
  ran({ type: "session.execution.started", data: { sessionID: "ses_busy" } })
  ran({ type: "session.execution.started", data: { sessionID: "ses_done" } })
  ran({ type: "session.execution.succeeded", data: { sessionID: "ses_done" } })
  ran({ type: "session.execution.started", data: {} })
  expect([...running]).toEqual(["ses_busy"])
  const told: string[] = []
  const seen = watchShown(id => told.push(id))
  seen({ type: "session", sessionID: "ses_here" }, running, 0)
  ran({ type: "session.execution.interrupted", data: { sessionID: "ses_busy" } })
  seen({ type: "session", sessionID: "ses_here" }, running, SHOWN_EVERY)
  expect(told).toEqual(["ses_busy", "ses_here", "ses_here"])
})

// 集まりは、変わったときと、空でなければ送り直す間隔ごとに、使っている matomezu へ送る。空のままなら送らない
test("the offscreen conversations go to matomezu when they change and again while not empty", async () => {
  const sent: string[] = []
  const p: Processes = {
    run: async (_m, args, input) => {
      sent.push(`${args.slice(0, 3).join(" ")} ${input}`)
      return { out: "" }
    },
    spawn: () => ({ exitCode: null, signalCode: null, kill() {} }),
  }
  const stop = startOffscreen({ bin: "/x/offscreen-matomezu" }, p)
  try {
    const s = newSeen()
    sendOffscreen(s, p, 0)
    onShown(s, "ses_gone", 0)
    sendOffscreen(s, p, 10_000)
    sendOffscreen(s, p, OFFSCREEN_AFTER + 1)
    sendOffscreen(s, p, OFFSCREEN_AFTER + 2)
    sendOffscreen(s, p, OFFSCREEN_AFTER + 15_001)
    onShown(s, "ses_gone", OFFSCREEN_AFTER + 20_000)
    sendOffscreen(s, p, OFFSCREEN_AFTER + 20_000)
    sendOffscreen(s, p, OFFSCREEN_AFTER + 60_000)
    await new Promise(resolve => setTimeout(resolve, 0)) // 送るのは待たない
    expect(sent).toEqual([
      'opencode hook offscreen {"sessions":["ses_gone"]}',
      'opencode hook offscreen {"sessions":["ses_gone"]}',
      'opencode hook offscreen {"sessions":[]}',
      'opencode hook offscreen {"sessions":["ses_gone"]}',
    ])
  } finally {
    stop()
  }
})
