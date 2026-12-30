// 起こす知らせを受けるプログラム（watch）が終わったら立て直し、続かなければ会話に 1 度だけ伝える
import { expect, test } from "bun:test"
import { type Child, RESTART_MAX, WATCH_STEADY, Watch, type WatchPorts } from "../../../clients/claude-code/hooks/watch"

type Piece = { stream: "stdout" | "stderr"; text: string }
type End = { code: number | null; signal: string | null }

// child は、pieces を書いてから end で終わる watch
const child = (pieces: Piece[], end: End): Child => ({
  async *[Symbol.asyncIterator]() {
    yield* pieces
  },
  result: Promise.resolve(end),
})
const exits = (code: number, ...pieces: Piece[]) => child(pieces, { code, signal: null })
const UNNEEDED = 4

// world は、偽の口: launches を順に起動し、尽きたら待てなくなる（会話が終わった）。ran は、起動 1 つが動いた長さ
const world = (launches: (() => Child)[], ran: number[] = []) => {
  const waits: number[] = []
  const lines: string[] = []
  let at = 0
  let started = 0
  const ports: WatchPorts = {
    spawn: () => {
      const launch = launches[started]
      if (!launch) throw new Error("no more")
      at += ran[started] ?? 0
      started++
      return launch()
    },
    line: line => lines.push(line),
    wait: async ms => {
      waits.push(ms)
      if (started >= launches.length) throw new Error("the conversation ended")
      at += ms
    },
    now: () => at,
  }
  return { ports, waits, lines, started: () => started, now: () => at, watch: new Watch() }
}

test("終わったら、終わりの値が 0 でも立て直し、立て直したあとの知らせも受ける", async () => {
  const w = world([
    () => exits(0, { stream: "stdout", text: '"a"\n"b' }),
    () => exits(1, { stream: "stdout", text: '"c' }, { stream: "stdout", text: '"\n' }),
  ])
  await w.watch.run(w.ports)
  expect(w.started()).toBe(2)
  // 途中で切れた行は、次に起動した watch の行につながない
  expect(w.lines).toEqual(['"a"', '"c"'])
})

test("起動できなくても、続けて終わるたびに間を倍にして、上限で立て直し続ける", async () => {
  const w = world(
    Array.from({ length: 9 }, () => () => {
      throw new Error("ENOENT")
    }),
  )
  await w.watch.run(w.ports)
  expect(w.waits).toEqual([1000, 2000, 4000, 8000, 16000, 32000, RESTART_MAX, RESTART_MAX, RESTART_MAX])
})

test("動き続けたあとに終わったら、間を初めに戻す", async () => {
  const w = world([() => exits(1), () => exits(1), () => exits(1)], [0, 0, WATCH_STEADY])
  await w.watch.run(w.ports)
  expect(w.waits).toEqual([1000, 2000, 1000])
})

test("この会話では要らないと答えたら、立て直さず、何も伝えない", async () => {
  const w = world([() => exits(UNNEEDED), () => exits(0)])
  await w.watch.run(w.ports)
  expect(w.started()).toBe(1)
  expect(w.waits).toEqual([])
  expect(w.watch.failed("S", w.now())).toBeUndefined()
})

test("間が上限まで延びても続かないときだけ、訳を、伝わるまで会話ごとに渡す", async () => {
  const crash: Piece = { stream: "stderr", text: "panic: boom\n\ngoroutine 1 [running]:\nmain.go:1\n" }
  const few = world(Array.from({ length: 6 }, () => () => exits(2, crash)))
  await few.watch.run(few.ports)
  expect(few.watch.failed("S", few.now())).toBeUndefined()

  const many = world(Array.from({ length: 7 }, () => () => exits(2, crash)))
  await many.watch.run(many.ports)
  const why = "exit status 2; last output: panic: boom"
  expect(many.watch.failed("S", many.now())).toBe(why)
  // 参加していない会話では matomezu が伝えないので、次のターンでもう一度渡す
  many.watch.answered("S", why, ["a note waits"])
  expect(many.watch.failed("S", many.now())).toBe(why)
  many.watch.answered("S", why, ["a note waits", `stopped (${why}).`])
  expect(many.watch.failed("S", many.now())).toBeUndefined()
  expect(many.watch.failed("S2", many.now())).toBe(why)
})

test("立て直した watch が動き続けていれば、伝えない", async () => {
  const stays: Child = {
    async *[Symbol.asyncIterator]() {
      await new Promise(() => {})
    },
    result: new Promise(() => {}),
  }
  const w = world([...Array.from({ length: 7 }, () => () => exits(1)), () => stays])
  void w.watch.run(w.ports)
  while (w.started() < 8) await new Promise(r => setImmediate(r))
  expect(w.watch.failed("S", w.now() + WATCH_STEADY)).toBeUndefined()
  expect(w.watch.failed("S", w.now() + WATCH_STEADY - 1)).toBe("exit status 1")
})
