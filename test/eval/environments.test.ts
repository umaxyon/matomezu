// 環境を確かめる道具の、合否の判定・起動前の守り・偽のモデルの応答
import { expect, test } from "bun:test"
import { answer, BACK, type Message, order, Script, sse } from "../../eval/environments/tool/fake"
import { outside } from "../../eval/environments/tool/guard"
import { FAKE_STEPS, type Result, report, type Step, stopsAt, verdict } from "../../eval/environments/tool/steps"

const all = (failed: Step[] = []): Result[] =>
  FAKE_STEPS.map(step => ({ step, ok: !failed.includes(step), seconds: 1, note: "a|b\nc" }))

test("クリア・要約・開き直しのあとの失敗だけは、✓ の条件を止めない", () => {
  expect(verdict(FAKE_STEPS, all()).pass).toBe(true)
  expect(verdict(FAKE_STEPS, all(["clear", "compact", "reopen"])).pass).toBe(true)
  for (const s of ["prepare", "window", "join", "wake", "leave"] as const)
    expect(verdict(FAKE_STEPS, all([s])).pass).toBe(false)
})

test("流していない段があれば、条件を満たさない", () => {
  const cut = all().filter(r => r.step !== "leave")
  expect(verdict(FAKE_STEPS, cut)).toEqual({ pass: false, failed: [], missing: ["leave"] })
  expect(verdict(FAKE_STEPS, []).pass).toBe(false)
})

test("参加や知らせが落ちたら、そこでやめる", () => {
  expect(FAKE_STEPS.filter(stopsAt)).toEqual(["prepare", "window", "join", "wake"])
})

test("結果の表は、メモの改行と縦線で崩れない", () => {
  const about = { title: "t", version: "1", os: "o", commit: "c", model: "m", plugin: "p" }
  const text = report(about, FAKE_STEPS, all(["wake"]))
  expect(text).toContain("| 4 知らせ | 不合格 | 1.0 秒 | a/b c |")
  expect(text).toContain("✓ の条件を満たさない")
})

test("試しのフォルダの外を指す環境変数と、無い環境変数を断る", () => {
  const env = { HOME: "/t/run/user", XDG_STATE_HOME: "/home/me/.local/state", MATOMEZU_HOME: "/t/run-2/.home" }
  expect(outside("/t/run", env, ["HOME"])).toEqual([])
  expect(outside("/t/run", env, ["HOME", "XDG_STATE_HOME", "MATOMEZU_HOME", "XDG_DATA_HOME"])).toHaveLength(3)
  expect(outside("/t/run", { HOME: "/t/run/../me" }, ["HOME"])).toHaveLength(1)
})

const tools = ["question", "execute"]
const say = (s: Script, text: string, before: Message[] = [], session = "a") =>
  s.decide({ session, tools, messages: [...before, { role: "user", content: text }] })

test("合言葉を打ち返し、「参加して」と打つまで、参加を頼まない", () => {
  const s = new Script("はなび1234")
  expect(say(s, "参加して")).toEqual({ say: expect.stringContaining("はなび1234") })
  expect(s.echoed).toBe(false)
  say(s, "はなび1234")
  expect(s.echoed).toBe(true)
  expect(say(s, "参加して")).toMatchObject({
    call: { name: "execute", args: expect.stringContaining("tools.matomezu.join(") },
  })
  expect(say(s, "参加して")).toHaveProperty("say")
})

test("自分の返事に出した合言葉では、打ち返したとみなさない", () => {
  const s = new Script("はなび1234")
  s.decide({
    session: "a",
    tools,
    messages: [
      { role: "user", content: "こんにちは" },
      { role: "assistant", content: "合言葉は「はなび1234」です" },
      { role: "user", content: "はい" },
    ],
  })
  expect(s.echoed).toBe(false)
})

test("知らせの印には 1 度だけ従い、呼んだツールの結果を覚える", () => {
  const s = new Script("w", () => "1")
  const notice = `matomezu from AI "tester": "合言葉の確かめ ${order("ping", "ab12")}"`
  expect(say(s, notice)).toMatchObject({ call: { id: "call_1", args: expect.stringContaining("ab12") } })
  const after: Message[] = [
    { role: "user", content: notice },
    { role: "assistant", content: null },
    { role: "tool", tool_call_id: "call_1", content: "not-joined" },
  ]
  expect(s.decide({ session: "a", tools, messages: after })).toHaveProperty("say")
  expect(s.callOf("ab12")).toMatchObject({ kind: "ping", session: "a", result: "not-joined" })
})

test("開き直した窓から打たれた会話を覚える", () => {
  const s = new Script("w")
  say(s, "こんにちは", [], "a")
  expect(s.back).toBe("")
  say(s, BACK, [], "b")
  expect(s.back).toBe("b")
})

test("要約の依頼と会話の題名には、ツールを呼ばずに答える", () => {
  const s = new Script("w")
  const summary = say(s, "You MUST summarize the conversation above", [{ role: "user", content: order("ping", "zz") }])
  expect(summary).toHaveProperty("say")
  expect(s.summaries).toBe(1)
  expect(
    s.decide({ session: "a", tools: [], messages: [{ role: "user", content: order("ping", "zz") }] }),
  ).toHaveProperty("say")
})

// 製品と同じ形で頼み、読み取った要求と、返した SSE の data を見る
function asked(path: string, headers: Record<string, string>, body: object) {
  const script = new Script("w")
  const got = answer(script, `/v1${path}`, new Headers(headers), body)
  const data = (got?.sse ?? "").split("\n").filter(l => l.startsWith("data: "))
  return { script, ask: got?.ask, data: data.map(l => JSON.parse(l.slice(6))) }
}

test("Claude Code の形: 塊を分けて読み、ツールの呼び出しを tool_use で返す", async () => {
  const { ask, data } = asked(
    "/messages",
    { "x-claude-code-session-id": "s1" },
    {
      model: "m",
      tools: [{ name: "Bash" }, { name: "mcp__plugin_matomezu_matomezu__send_message" }],
      messages: [
        { role: "user", content: "こんにちは" },
        { role: "assistant", content: [{ type: "tool_use", id: "c0" }] },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "c0", content: "済み" },
            { type: "text", text: order("ping", "zz") },
          ],
        },
      ],
    },
  )
  expect(ask?.session).toBe("s1")
  expect(ask?.messages[2]).toEqual({ role: "tool", tool_call_id: "c0", content: "済み" })
  expect(data.find(e => e.type === "content_block_start").content_block.name).toBe(
    "mcp__plugin_matomezu_matomezu__send_message",
  )
  expect(JSON.parse(data.find(e => e.type === "content_block_delta").delta.partial_json).text).toContain("zz")
  expect(data.find(e => e.type === "message_delta").delta.stop_reason).toBe("tool_use")
})

test("Claude Code の要約の頼みは、後ろに文脈の文が付いても見分ける", async () => {
  const { script } = asked(
    "/messages",
    {},
    {
      tools: [{ name: "Bash" }],
      messages: [
        { role: "user", content: "CRITICAL: Respond with TEXT ONLY. Do NOT call any tools." },
        { role: "system", content: "# Environment" },
      ],
    },
  )
  expect(script.summaries).toBe(1)
})

test("Codex の形: namespace の中のツールを、namespace を付けて呼び返す", async () => {
  const { ask, data } = asked(
    "/responses",
    { "thread-id": "t1" },
    {
      tools: [
        { type: "function", name: "exec_command" },
        { type: "namespace", name: "mcp__matomezu", tools: [{ name: "send_message" }] },
      ],
      input: [
        { type: "function_call", call_id: "c0" },
        { type: "function_call_output", call_id: "c0", output: "済み" },
        { type: "message", role: "user", content: [{ type: "input_text", text: order("ping", "zz") }] },
      ],
    },
  )
  expect(ask?.session).toBe("t1")
  expect(ask?.messages.map(m => m.role)).toEqual(["assistant", "tool", "user"])
  expect(data.map(e => e.type)).toEqual(["response.created", "response.output_item.done", "response.completed"])
  expect(data[1].item).toMatchObject({ type: "function_call", namespace: "mcp__matomezu", name: "send_message" })
})

test("Codex の要約の頼みは、ツールが無くても題名の頼みと取り違えない", async () => {
  const { script } = asked(
    "/responses",
    {},
    {
      input: [{ role: "user", content: [{ text: "You are performing a CONTEXT CHECKPOINT COMPACTION." }] }],
    },
  )
  expect(script.summaries).toBe(1)
})

test("SSE は、ツールの呼び出しと終わりの印を含む", () => {
  const text = sse("m", { call: { id: "c", name: "execute", args: "{}" } })
  expect(text).toContain('"finish_reason":"tool_calls"')
  expect(text.endsWith("data: [DONE]\n\n")).toBe(true)
})
