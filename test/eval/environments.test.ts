// 環境を確かめる道具の、合否の判定・起動前の守り・偽のモデルの応答
import { expect, test } from "bun:test"
import { BACK, type Message, order, Script, sse } from "../../eval/environments/tool/fake"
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

test("SSE は、ツールの呼び出しと終わりの印を含む", () => {
  const text = sse("m", { call: { id: "c", name: "execute", args: "{}" } })
  expect(text).toContain('"finish_reason":"tool_calls"')
  expect(text.endsWith("data: [DONE]\n\n")).toBe(true)
})
