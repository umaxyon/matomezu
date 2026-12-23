import { expect, test } from "bun:test"
import { elapsedAt, uncertain } from "../../eval/follow/bare/clock"
import { measure, replay } from "../../eval/follow/bare/context"
import { tokensOf } from "../../eval/follow/bare/records"
import type { Event } from "../../eval/follow/bare/score"

const timestamp = (at: number) => new Date(at).toISOString()
const notice = 'matomezu (from plugin @matomezu/workflow): "秘密🦉"'
function run(rows: object[], events: Event[] = []) {
  const files = [rows.map(row => JSON.stringify(row)).join("\n")]
  return measure(
    {
      startedAt: timestamp(0),
      seconds: 2,
      tokens: { dev_work: tokensOf(files) },
      events: [{ kind: "notice", at: 500, actor: "host" }, ...events],
    },
    files,
  )
}

test("Claude の分割、通知の控え、同文の再送を分け、本文は出さない", () => {
  const reply = (n: number) => ({
    type: "assistant",
    timestamp: timestamp(900),
    message: {
      id: "a",
      usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: n },
    },
  })
  const r = run(
    [
      { timestamp: timestamp(10), attachment: { type: "hook_additional_context", content: [notice] } },
      { type: "queue-operation", timestamp: timestamp(490), content: notice },
      { type: "user", timestamp: timestamp(510), message: { content: `<event>${notice}</event>` } },
      reply(1),
      reply(2),
    ],
    [
      { kind: "desk", at: 500, actor: "ai" },
      { kind: "desk", at: 700, actor: "ai" },
    ],
  )
  expect(r.issues).toEqual([])
  expect(r.peakInput).toBe(60)
  expect(r.stages[1]).toMatchObject({ requests: 1, output: 2, rereadDesk: 1, notices: 1, duplicateChars: 3 })
  expect(JSON.stringify(r)).not.toContain("秘密")
})

const usage = (at: number, n: number) => ({
  type: "event_msg",
  timestamp: timestamp(at),
  payload: {
    type: "token_count",
    info: {
      total_token_usage: { input_tokens: n, cached_input_tokens: 2, cache_write_input_tokens: 0, output_tokens: 1 },
      last_token_usage: { input_tokens: 10 },
    },
  },
})
const message = (at: number) => ({
  type: "response_item",
  timestamp: timestamp(at),
  payload: { role: "user", content: [{ text: notice }] },
})

test("Codex の累計を差分にし、同じ累計を除き、回答と再開を分ける", () => {
  const r = run(
    [message(10), usage(50, 10), message(500), usage(510, 10), message(800), usage(900, 20)],
    [
      { kind: "answer", at: 600, actor: "user" },
      { kind: "receivedAnswer", at: 800, actor: "ai" },
    ],
  )
  expect(r.issues).toEqual([])
  expect(r.tokens?.input).toBe(18)
  expect(r.peakInput).toBe(10)
  expect(r.stages.map(s => s.requests)).toEqual([1, 0, 0, 1])
  expect(r.stages.at(-1)?.ms).toBe(1200)
})

test("欠測をゼロとせず、累計の巻き戻りと単回の抜けを検出する", () => {
  expect(run([]).tokens).toBeNull()
  expect(run([usage(10, 20), usage(20, 10)]).tokens).toBeNull()
  expect(run([usage(10, 20)]).peakInput).toBeNull()
})

test("時計が戻る前後を補正し、二度現れた時刻は区別できない", () => {
  const jumps = [{ from: 1000, to: 3000, correction: 1900 }]
  expect(elapsedAt(900, jumps)).toBe(900)
  expect(elapsedAt(1000, jumps)).toBeNull()
  expect(elapsedAt(3000, jumps)).toBeNull()
  expect(elapsedAt(3100, jumps)).toBe(5000)
})

test("作成量がなくても Codex の出力と再利用は残す", () => {
  const row = usage(10, 10)
  Reflect.deleteProperty(row.payload.info.total_token_usage, "cache_write_input_tokens")
  expect(run([row]).tokens).toEqual({ input: null, cacheWrite: null, cacheRead: 2, output: 1 })
})

test("逆行区間に1件だけ、または割当通知だけなら順序は確定し、実時間は不明のまま", () => {
  const jumps = [{ from: 100, to: 300, correction: 190 }]
  const notice = { kind: "notice", at: 100 }
  expect(uncertain(jumps, [], [{ at: 99 }, { at: 300 }, { at: 301 }])).toBe(false)
  expect(uncertain(jumps, [notice, { ...notice, at: 300 }], [])).toBe(false)
  expect(uncertain(jumps, [notice, { kind: "read", at: 300 }], [])).toBe(true)
  expect(uncertain(jumps, [], [{ at: 100 }, { at: 300 }])).toBe(true)
  expect(elapsedAt(300, jumps)).toBeNull()
})

test("同じ区間の独立した道具だけなら採点順に影響しない。完了との混在・常駐との混在・同一 ID の逆順は無効", () => {
  const jumps = [{ from: 100, to: 300, correction: 190 }]
  const a = { at: 230, kind: "call", id: "a" }
  const b = { at: 120, kind: "success", id: "b" }
  expect(uncertain(jumps, [a, b], [])).toBe(false)
  expect(uncertain(jumps, [a, { ...b, id: "a" }], [])).toBe(true)
  expect(uncertain(jumps, [{ ...a, action: "ticket-complete" }], [])).toBe(false)
  expect(uncertain(jumps, [{ ...a, action: "ticket-complete" }, b], [])).toBe(true)
  expect(uncertain(jumps, [a], [b])).toBe(true)
  const host: Event = { kind: "invalid", at: 600, actor: "host", action: "実モデル不一致または漏れ" }
  expect(replay("sum", [host], [], jumps)).toBe("invalid")
  expect(replay("sum", [], [host], jumps)).toBeNull()
})

test("ツールの返答に付いた通知の本文だけを測る", () => {
  const output = JSON.stringify({ content: [{ text: `返答\n${notice}` }] })
  const r = run([
    message(10),
    usage(50, 10),
    {
      type: "response_item",
      timestamp: timestamp(500),
      payload: { type: "custom_tool_call_output", output: [{ text: output }] },
    },
  ])
  expect(r.stages[1]?.noticeChars).toBe([...notice].length)
  expect(r.issues).toEqual([])
})
