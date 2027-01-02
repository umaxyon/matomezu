// 環境を確かめる道具の、合否の判定・起動前の守り・偽のモデルの応答
import { expect, test } from "bun:test"
import { answer, BACK, type Message, order, Script, sse } from "../../eval/environments/tool/fake"
import { closed, outside } from "../../eval/environments/tool/guard"
import { FAKE_STEPS, type Result, report, type Step, stopsAt, verdict } from "../../eval/environments/tool/steps"
import { FREE, KEYS, keysym } from "../../eval/environments/tool/xvfb"

const all = (failed: Step[] = []): Result[] =>
  FAKE_STEPS.map(step => ({ step, ok: !failed.includes(step), seconds: 1, note: "a|b\nc" }))

test("クリア・要約・開き直し・許可待ちの失敗だけは、✓ の条件を止めない", () => {
  expect(verdict(FAKE_STEPS, all()).pass).toBe(true)
  expect(verdict(FAKE_STEPS, all(["clear", "compact", "reopen", "permit"])).pass).toBe(true)
  for (const s of ["prepare", "window", "join", "wake", "leave"] as const)
    expect(verdict(FAKE_STEPS, all([s])).pass).toBe(false)
})

test("未対応と分かっている段は、落ちても不合格に数えず、通ったら分かる", () => {
  const limits = { unsupported: ["clear"] as Step[] }
  expect(verdict(FAKE_STEPS, all(["clear", "reopen"]), limits)).toEqual({
    pass: true,
    failed: ["reopen"],
    missing: [],
    unsupported: ["clear"],
    works: [],
  })
  expect(verdict(FAKE_STEPS, all(), limits)).toMatchObject({ failed: [], unsupported: [], works: ["clear"] })
  const about = { title: "t", version: "1", os: "o", commit: "c", model: "m", plugin: "p" }
  expect(report(about, FAKE_STEPS, all(["clear"]), limits)).toContain("クリアのあと | 未対応 |")
})

test("対象外の段は、流していなくても条件を止めない", () => {
  const cut = all().filter(r => r.step !== "wake")
  expect(verdict(FAKE_STEPS, cut, { outside: ["wake"] })).toMatchObject({ pass: true, missing: [] })
  expect(verdict(FAKE_STEPS, cut).pass).toBe(false)
})

test("流していない段があれば、条件を満たさない", () => {
  const cut = all().filter(r => r.step !== "leave")
  expect(verdict(FAKE_STEPS, cut)).toEqual({ pass: false, failed: [], missing: ["leave"], unsupported: [], works: [] })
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

test("偽のモデルの回は、この機械の中と、要る配布元のほかにつながせない", () => {
  const env = closed(["downloads.example.com"])
  for (const k of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"])
    expect(env[k]).toBe("http://127.0.0.1:9")
  for (const k of ["NO_PROXY", "no_proxy"]) expect(env[k]).toBe("127.0.0.1,localhost,::1,downloads.example.com")
  expect(closed().NO_PROXY).toBe("127.0.0.1,localhost,::1")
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

test("許可の要るコマンドは、製品のシェルのツールで、会話のフォルダの外に書く", () => {
  const ask = (...names: string[]) =>
    new Script(
      "w",
      () => "1",
      c => `C:\\t\\permitted-${c}`,
    ).decide({
      session: "a",
      tools: [...names, "other"],
      messages: [{ role: "user", content: order("permit", "ab12") }],
    })
  const command = 'echo ok > "C:/t/permitted-ab12"'
  expect(ask("Bash")).toMatchObject({ call: { name: "Bash", args: expect.stringContaining(JSON.stringify(command)) } })
  for (const name of ["exec_command", "shell_command"])
    expect(ask(name)).toMatchObject({
      call: { name, args: expect.stringMatching(/permitted-ab12.*require_escalated/) },
    })
  expect(ask("functions\u0000_exec_command")).toMatchObject({ call: { name: "functions\u0000_exec_command" } })
  expect(ask("functions\u0000_exec")).toMatchObject({
    call: { name: "functions\u0000_exec", args: expect.stringContaining("tools.exec_command(") },
  })
  expect(ask("read")).toEqual({ say: expect.stringContaining("ツールが無い") })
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
  const data = (got?.sse ?? "").split("\n").filter(l => l.startsWith("data: {"))
  return { script, ask: got?.ask, whole: got?.whole, data: data.map(l => JSON.parse(l.slice(6))) }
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
  expect(data.map(e => e.sequence_number)).toEqual(data.map((_, n) => n))
  expect(data.at(-1).type).toBe("response.completed")
  expect(data.find(e => e.type === "response.output_item.done").item).toMatchObject({
    type: "function_call",
    namespace: "mcp__matomezu",
    name: "send_message",
  })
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

test("Codex のデスクトップ版の形: 入力の中のツールを読み、exec の JavaScript から呼ぶ", () => {
  const input = [
    {
      type: "additional_tools",
      role: "developer",
      tools: [{ type: "namespace", name: "functions", tools: [{ name: "exec" }, { name: "wait" }] }],
    },
    { type: "custom_tool_call", call_id: "c0" },
    { type: "custom_tool_call_output", call_id: "c0", output: [{ type: "input_text", text: "済み" }] },
    { type: "message", role: "user", content: [{ type: "input_text", text: order("ping", "zz") }] },
  ]
  const { ask, data } = asked("/responses", { "thread-id": "t1" }, { stream: true, input })
  expect(ask?.messages.map(m => m.role)).toEqual(["assistant", "tool", "user"])
  const { item } = data.find(e => e.type === "response.output_item.done")
  expect(item).toMatchObject({ type: "custom_tool_call", namespace: "functions", name: "exec" })
  expect(item.input).toContain('await tools.mcp__matomezu__send_message({"to":"tester"')
  // 題名の頼みにも同じツールが付くが、会話とは数えない
  const title = asked(
    "/responses",
    { "thread-id": "t2" },
    { stream: true, input, text: { format: { type: "json_schema" } } },
  )
  expect(title.script.sessions.size).toBe(0)
})

test("決まり文だけで起こされたら、matomezu のツールを呼んで中身を読む", () => {
  const { script } = asked(
    "/responses",
    { "thread-id": "t1" },
    {
      tools: [
        { type: "namespace", name: "mcp__matomezu", tools: [{ name: "list_workrooms" }, { name: "send_message" }] },
      ],
      input: [{ role: "user", content: "matomezu: You have a notice. Call any matomezu tool to read it.\n" }],
    },
  )
  expect([...script.calls.values()].map(c => c.kind)).toEqual(["read"])
})

test("窓に打つ字は、Unicode の番号のキーにする。割り当てるキーは、修飾キーと Enter などに重ならない", () => {
  expect(keysym("a")).toBe(0x61)
  expect(keysym("あ")).toBe(0x01003042)
  const taken = [...Object.values(KEYS), 22, 37, 50, 62, 64, 66, 77, 108] // Backspace・Ctrl・Shift・Alt・CapsLock・NumLock
  expect(FREE.filter(k => taken.includes(k))).toEqual([])
})

test("Grok Build の形: MCP のツールを、サーバーと名前を渡して呼ぶ", () => {
  const { ask, data } = asked(
    "/chat/completions",
    { "x-grok-session-id": "g1" },
    {
      tools: ["Shell", "CallMcpTool"].map(name => ({ type: "function", function: { name } })),
      messages: [{ role: "user", content: order("ping", "zz") }],
    },
  )
  expect(ask?.session).toBe("g1")
  const call = data[0].choices[0].delta.tool_calls[0].function
  expect(call.name).toBe("CallMcpTool")
  expect(JSON.parse(call.arguments)).toMatchObject({ server: "matomezu", toolName: "send_message" })
})

test("Grok Build の、use_tool だけがある形", () => {
  const ask = (content: string) =>
    asked(
      "/chat/completions",
      { "x-grok-session-id": "g1" },
      {
        tools: ["run_terminal_command", "search_tool", "use_tool"].map(name => ({
          type: "function",
          function: { name },
        })),
        messages: [{ role: "user", content }],
      },
    )
  const call = ask(order("ping", "zz")).data[0].choices[0].delta.tool_calls[0].function
  expect(call.name).toBe("use_tool")
  expect(JSON.parse(call.arguments)).toMatchObject({
    tool_name: "matomezu__send_message",
    tool_input: { to: "tester" },
  })
  expect(ask("Your task is to produce a faithful, concise summary of the conversation so far").script.summaries).toBe(1)
})

test("Grok Build の要約の頼みは、system の文で見分ける", () => {
  const { script } = asked(
    "/chat/completions",
    {},
    {
      messages: [
        { role: "system", content: "You are tasked with summarizing the following conversation." },
        { role: "user", content: order("ping", "zz") },
      ],
    },
  )
  expect(script.summaries).toBe(1)
})

test("Antigravity の形: 会話の id を system から、打った文を印の中から読み、MCP のツールを名前を渡して呼ぶ", () => {
  const ask = (content: string, properties = {}) =>
    asked(
      "/chat/completions",
      {},
      {
        tools: ["run_command", "send_message", "call_mcp_tool"].map(name => ({
          type: "function",
          function: { name, parameters: { properties } },
        })),
        messages: [
          {
            role: "system",
            content: [
              { type: "text", text: "App Data Directory: /x\nConversation ID: a1\nArtifact Directory Path: /x/a1" },
            ],
          },
          {
            role: "user",
            content: `<USER_REQUEST>\n${content}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2027-01-03\n</ADDITIONAL_METADATA>`,
          },
        ],
      },
    )
  const ping = ask(order("ping", "zz"))
  expect(ping.ask?.session).toBe("a1")
  const call = ping.data[0].choices[0].delta.tool_calls[0].function
  expect(call.name).toBe("call_mcp_tool")
  expect(JSON.parse(call.arguments)).toMatchObject({
    ServerName: "matomezu_matomezu",
    ToolName: "send_message",
    Arguments: { to: "tester" },
  })
  // 閉じ込めの中では、聞かずに動く。閉じ込めの無い Windows では、この項目を断る
  const permit = (properties: object) =>
    JSON.parse(ask(order("permit", "yy"), properties).data[0].choices[0].delta.tool_calls[0].function.arguments)
  expect(permit({ BypassSandbox: {} })).toMatchObject({ BypassSandbox: true })
  expect(permit({})).not.toHaveProperty("BypassSandbox")
  // 後ろに付いた文が混ざらず、決まり文だけで起こされたと分かる
  const wake = ask("matomezu: You have a notice. Call any matomezu tool to read it.")
  expect(JSON.parse(wake.data[0].choices[0].delta.tool_calls[0].function.arguments)).toMatchObject({
    ToolName: "list_workrooms",
  })
  expect(
    ask(
      "You have been working on the task described above but have not yet completed\nit. Write a continuation summary",
    ).script.summaries,
  ).toBe(1)
})

test("次の文の予測には、打つ所に文を出さない返事をする", () => {
  const reply = new Script("w").decide({
    session: "a",
    tools: [],
    messages: [{ role: "user", content: "Predict the user's next message" }],
  })
  expect(reply).toEqual({ say: "NONE" })
})

test("Muse Code の形: namespace と名前を . でつないで呼ぶ", () => {
  const { ask, data } = asked(
    "/responses",
    { "x-tbh-session-id": "m1" },
    {
      stream: true,
      tools: [
        { type: "function", name: "bash" },
        { type: "namespace", name: "mcp__matomezu", tools: [{ name: "send_message" }] },
      ],
      input: [{ role: "user", content: order("ping", "zz") }],
    },
  )
  expect(ask?.session).toBe("m1")
  const { item } = data.find(e => e.type === "response.output_item.done")
  expect(item.name).toBe("mcp__matomezu.send_message")
  expect(item.namespace).toBeUndefined()
})

test("Muse Code の要約は、頼まれた見出しを全部そろえ、1 つの JSON で返す", () => {
  const { script, whole } = asked(
    "/responses",
    { "x-tbh-session-id": "m1" },
    { input: [{ role: "user", content: "Summarize the preceding session.\n## Current State\n## Pending Tasks\n" }] },
  )
  expect(script.summaries).toBe(1)
  expect(whole.status).toBe("completed")
  expect(whole.output[0].content[0].text.match(/^## .+$/gm)).toEqual(["## Current State", "## Pending Tasks"])
})

test("SSE は、ツールの呼び出しと終わりの印を含む", () => {
  const text = sse("m", { call: { id: "c", name: "execute", args: "{}" } })
  expect(text).toContain('"finish_reason":"tool_calls"')
  expect(text.endsWith("data: [DONE]\n\n")).toBe(true)
})
