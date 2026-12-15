import { expect, test } from "bun:test"
import { ANSWERED_EVENT, Answers, answeredInput } from "../../../clients/claude-code/hooks/answers"

const bash = { tool: "Bash", input: { command: "ls" } }

test("問いになった呼び出しだけ、動き出すときに 1 度返す", () => {
  const answers = new Answers()
  answers.checked("t1", "ask", bash)
  answers.checked("t2", "allow", bash)
  answers.checked("t3", "deny", bash)
  expect(answers.ran("t2")).toBeUndefined()
  expect(answers.ran("t1")).toEqual(bash)
  expect(answers.ran("t1")).toBeUndefined()
})

test("呼び出しの id の無い問い（$.tool.check の問い合わせなど）は覚えない", () => {
  const answers = new Answers()
  answers.checked(undefined, "ask", bash)
  expect(answers.ran(undefined)).toBeUndefined()
})

test("断られて動き出さなかった呼び出しは、ターンの終わりに忘れる", () => {
  const answers = new Answers()
  answers.checked("t1", "ask", bash)
  answers.forget()
  expect(answers.ran("t1")).toBeUndefined()
})

test("常駐に渡す入力は、PermissionRequest のフックと同じ名前の項目で、サブエージェントの id は在るときだけ", () => {
  expect(JSON.parse(answeredInput("S1", "/t/S1.jsonl", bash))).toEqual({
    session_id: "S1",
    transcript_path: "/t/S1.jsonl",
    hook_event_name: ANSWERED_EVENT,
    tool_name: "Bash",
    tool_input: { command: "ls" },
  })
  expect(JSON.parse(answeredInput("S1", "/t/S1.jsonl", { ...bash, agentId: "a1" })).agent_id).toBe("a1")
  // 会話の記録が無ければ添えない
  expect("transcript_path" in JSON.parse(answeredInput("S1", "", bash))).toBe(false)
})
