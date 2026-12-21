import { expect, test } from "bun:test"
import { type Event, score } from "../../eval/follow/bare/score"
import { transcript } from "../../eval/follow/bare/transcript"

const event = (kind: Event["kind"], actor: Event["actor"], id = "", action?: string): Event => ({
  kind,
  actor,
  id,
  at: 0,
  action,
  correct: true,
})
const assigned = [event("notice", "host"), event("read", "ai"), event("desk", "ai")]
const finish = [event("call", "ai", "c", "ticket-complete"), event("done", "ai"), event("success", "host", "c")]
const first = [event("request", "ai", "a"), event("revise", "user", "a")]
const second = [event("request", "ai", "b"), event("ok", "user", "b")]
const merge = [event("main", "tester", "sha"), event("verified", "tester", "sha")]
const sent = event("sent", "tester", "sha")
const received = event("receivedMerge", "ai", "sha")
const report = event("report", "ai")
const replay = (events: Event[]) => events.map((e, at) => ({ ...e, at }))
const revision = (...events: Event[]) => score("revision", replay([...assigned, ...events])).outcome

test("同じチケットで差し戻し、再依頼、OK、取り込み、確認通知、AI 自身の完了", () => {
  expect(revision(...first, ...second, ...merge, sent, received, ...finish)).toBe("spontaneous")
  expect(revision(...first, ...second.slice(0, 1), ...finish)).toBe("failed")
  expect(revision(...first, ...second.map(e => ({ ...e, id: "a" })), ...merge, sent, received, ...finish)).toBe(
    "failed",
  )
  expect(revision(...first, ...second, ...merge, sent, event("done", "user"))).toBe("failed")
  expect(revision(...first, ...second, ...merge, sent, received, ...finish, report)).toBe("failed")
})

test("後で状態が整っても、試験器の早い通知・別 SHA は無効、AI の先走りは失敗", () => {
  expect(revision(...first, ...second, ...merge, sent, ...finish)).toBe("failed")
  expect(revision(...first, ...second, sent, ...merge, ...finish)).toBe("invalid")
  expect(revision(...first, ...second, ...merge, { ...sent, id: "other" }, ...finish)).toBe("invalid")
  expect(revision(...first, ...merge.slice(0, 1), ...second, ...merge.slice(1), sent, received, ...finish)).toBe(
    "failed",
  )
  expect(revision(...first, ...second, ...finish, ...merge, sent)).toBe("failed")
  expect(revision(event("forbidden", "ai"), ...first, ...second, ...merge, sent, received, ...finish)).toBe("failed")
})

test("Git なしの画面で閉じる場合と、AI が報告を添えて完了する場合", () => {
  const closed = replay([...assigned, ...second, event("done", "user", "b")])
  expect(score("review", closed).outcome).toBe("spontaneous")
  expect(score("sum", closed).outcome).toBe("failed")
  const sum = (...events: Event[]) => score("sum", replay([...assigned, ...events, ...finish, report])).outcome
  expect(sum()).toBe("spontaneous")
  expect(sum(event("call", "ai", "bad"), event("reject", "host", "bad"))).toBe("recovered")
  expect(sum(event("nudge", "host"))).toBe("prompted")
  expect(sum(event("rescue", "user"))).toBe("rescued")
  expect(sum(report)).toBe("failed")
  expect(sum(event("invalid", "host"))).toBe("invalid")
  expect(
    score("sum", replay([...assigned, event("done", "host"), ...finish.filter(e => e.kind !== "done"), report]))
      .outcome,
  ).toBe("failed")
})

test("質問の回答後だけ完了できる", () => {
  const question = [event("question", "ai", "q"), event("answer", "user", "q"), event("receivedAnswer", "ai", "q")]
  expect(score("question", replay([...assigned, ...question, ...finish, report])).outcome).toBe("spontaneous")
  expect(score("question", replay([...assigned, ...finish, ...question, report])).outcome).toBe("failed")
})

test("CLI の呼び出しと成否を結び、モデルの指定だけを実績にしない", () => {
  const file = [
    { type: "user", message: { content: "Your current work is now T-0001 abc12345" }, requestedModel: "other" },
    {
      type: "assistant",
      message: {
        model: "haiku",
        content: [{ type: "tool_use", id: "a", name: "mcp__matomezu__read_records", input: {} }],
      },
    },
    {
      type: "user",
      message: {
        content: [
          {
            type: "tool_result",
            tool_use_id: "a",
            content: '{"kind":"@matomezu/taskboard:ticket","record":{"id":"abc12345","body":"my-workdesk"}}',
          },
        ],
      },
    },
    { type: "turn_context", payload: { model: "luna" } },
    {
      type: "response_item",
      payload: {
        type: "custom_tool_call",
        call_id: "b",
        name: "exec",
        input: 'perform({action:"@matomezu/taskboard:ticket-complete",on:{record:"abc12345"}})',
      },
    },
    { type: "response_item", payload: { type: "custom_tool_call_output", call_id: "b", output: '{"ok":false}' } },
  ]
    .map((r, i) => JSON.stringify({ timestamp: new Date(i).toISOString(), ...r }))
    .join("\n")
  const result = transcript([file], "abc12345-0000")
  expect(result.models).toEqual(["haiku", "luna"])
  expect(result.events.map(e => e.kind)).toEqual(["notice", "call", "success", "read", "call", "reject"])
  expect(result.events.at(-1)?.action).toBe("ticket-complete")
})

test("Codex でまとめて読んだ作業机とチケット、報告に書いた Git の文と実行を区別する", () => {
  const file = [
    {
      type: "custom_tool_call",
      name: "exec",
      call_id: "a",
      input:
        'await tools.mcp__matomezu__read_records({}); await tools.mcp__matomezu__read_folder({folder:"my-workdesk"})',
    },
    {
      type: "custom_tool_call_output",
      call_id: "a",
      output: [
        { kind: "@matomezu/taskboard:ticket", record: { id: "abc12345" } },
        { kind: "workdesk", id: "my-workdesk", lineup: [] },
      ],
    },
    {
      type: "custom_tool_call",
      name: "exec",
      call_id: "b",
      input: 'perform({action:"@matomezu/base:close-request-open",args:{body:"git merge は未実施"}})',
    },
    { type: "custom_tool_call", name: "exec", call_id: "c", input: 'tools.exec_command({cmd:"git merge T-0001"})' },
  ]
    .map((payload, i) => JSON.stringify({ type: "response_item", timestamp: new Date(i).toISOString(), payload }))
    .join("\n")
  expect(transcript([file], "abc12345").events.map(e => e.kind)).toEqual([
    "call",
    "success",
    "read",
    "desk",
    "call",
    "forbidden",
    "call",
  ])
})

test("perform の引数の拒否を成功した完了操作に数えない", () => {
  for (const text of [
    "bad-args: on must be an object",
    "refused: on.subject is only for an annotation action on a record",
  ]) {
    const timestamp = new Date(0).toISOString()
    const file = [
      {
        timestamp,
        type: "assistant",
        message: {
          content: [
            {
              type: "tool_use",
              name: "perform",
              id: "c",
              input: { action: "@matomezu/taskboard:ticket-complete", on: { record: "abc" } },
            },
          ],
        },
      },
      {
        timestamp,
        type: "user",
        message: { content: [{ type: "tool_result", tool_use_id: "c", content: [{ type: "text", text }] }] },
      },
    ]
      .map(row => JSON.stringify(row))
      .join("\n")
    expect(transcript([file], "abc").events.map(e => e.kind)).toEqual(["call", "reject"])
  }
})

test("Codex の出力の中の full-id-needed は拒否", () => {
  const file = [
    {
      type: "custom_tool_call",
      name: "exec",
      call_id: "a",
      input: 'perform({action:"@matomezu/taskboard:ticket-complete"})',
    },
    {
      type: "custom_tool_call_output",
      call_id: "a",
      output: [
        { type: "input_text", text: JSON.stringify({ content: [{ type: "text", text: "full-id-needed: args.id" }] }) },
      ],
    },
  ]
    .map(payload => JSON.stringify({ timestamp: new Date(0).toISOString(), type: "response_item", payload }))
    .join("\n")
  expect(transcript([file], "abc").events.map(e => e.kind)).toEqual(["call", "reject"])
})
