// 偽のモデル: OpenAI の chat/completions と responses・Anthropic の messages の口（SSE）で、決まった返事とツールの呼び出しだけを返す。何を返すかは Script が決め、道具（run.ts）が見た事を読む。
// 確かめるのは配線（MCP・フック・知らせ）だけ。モデルが自分で参加の仕方を見つけられるかは、本物のモデルで見る

import { dirname } from "node:path"

export interface Message {
  role: string
  content?: string | { text?: string }[] | null
  tool_call_id?: string
}
export interface Ask {
  session: string
  messages: Message[]
  tools: string[]
  boxed?: boolean // run_command が、頼まなければ閉じ込めの中で動く（Antigravity。Windows には無い）
}
export type Reply = { say: string } | { call: { id: string; name: string; args: string } }

type Order = "ping" | "clear" | "probe" | "permit"
const ORDER = /\[\[(ping|clear|probe|permit):([0-9a-z]+)\]\]/g

// 送り手の役が、偽のモデルにさせる事を知らせの文に入れる印
export const order = (kind: Order, code: string): string => `[[${kind}:${code}]]`

export const textOf = (m: Message): string =>
  typeof m.content === "string" ? m.content : (m.content ?? []).map(p => p.text ?? "").join("\n")

// 参加の文に入る、ワークルームの名前の行（web/src/plugins/base の参加の文と、eval/follow の User の名前）
const JOINED = "Workroom name: dev_work"

// 中身を渡せない会話を起こす決まり文（internal/aiwire の WakeCallText）
const WAKE = "matomezu: You have a notice. Call any matomezu tool to read it."

// 開き直した窓に、人に打ってもらう文（窓が前の会話を出したかを見る）
export const BACK = "もどりました"

// 製品が会話の要約を頼む文の始まり
const SUMMARIZE =
  /^\s*(You MUST summarize|Summarize the preceding session|Create a (detailed )?summary|CRITICAL: Respond with TEXT ONLY|Your task is to (create a detailed|produce a faithful, concise) summary|You are performing a CONTEXT CHECKPOINT|You have been working on the task described above but have not yet completed)/i

export class Script {
  readonly calls = new Map<string, { kind: Order | "join" | "read"; code: string; session: string; result?: string }>()
  readonly sessions = new Set<string>()
  echoed = false
  toldJoined = false // 参加の文が会話に入った
  summaries = 0
  back = "" // 開き直した窓から BACK を打たれた会話
  refreshed = "" // クリアのあとの新しい会話
  private readonly handled = new Set<string>()
  constructor(
    readonly word: string, // 窓に出し、人に打ち返してもらう合言葉
    private readonly newId: () => string = () => crypto.randomUUID(),
    readonly permitted: (code: string) => string = code => code, // 許可の要るコマンドが書くファイル（会話のフォルダの外）
  ) {}

  // 知らせに最後に答えた会話（参加している会話）
  get now(): string {
    return [...this.calls.values()].filter(c => c.kind === "ping").at(-1)?.session ?? ""
  }

  // 印 code の頼みで呼んだツール
  callOf(code: string) {
    return [...this.calls.values()].find(c => c.code === code)
  }

  decide(ask: Ask): Reply {
    const last = ask.messages.at(-1)
    // 要約の頼みは、後ろに文脈の文が付く（Claude Code）ことも、ツールなしで来る（Codex）ことも、system に書いてある（Grok Build）こともある
    const system = ask.messages.find(m => m.role === "system")
    if (
      (system && textOf(system).includes("tasked with summarizing the following conversation")) ||
      SUMMARIZE.test(textOf(ask.messages.filter(m => m.role === "user").at(-1) ?? { role: "user" }))
    ) {
      this.summaries++
      // 見出しを決めて頼む製品（Muse Code）は、どれか 1 つでも無いと受け取らずに頼み直す
      const asked = textOf(ask.messages.filter(m => m.role === "user").at(-1) ?? { role: "user" }).match(/^## .+$/gm)
      return { say: (asked ?? ["## Objective", "## Work State"]).map(h => `${h}\n- matomezu の環境を確かめ、知らせを待っている`).join("\n\n") }
    }
    // 会話の題名・次の文の予測など、会話とは別の頼み（ツールが無いか、答えるためのツール 1 つだけ）。予測を返すと入力欄に出て、打った文と混ざる
    if (ask.tools.length <= 1)
      return { say: /Predict the user's next message/.test(ask.messages.map(textOf).join("\n")) ? "NONE" : "matomezu の環境の確かめ" }
    this.sessions.add(ask.session)
    for (const m of ask.messages) {
      const call = m.role === "tool" && m.tool_call_id ? this.calls.get(m.tool_call_id) : undefined
      if (call) call.result = textOf(m)
    }
    const given = ask.messages.filter(m => m.role !== "assistant").map(textOf)
    if (given.some(t => t.includes(JOINED))) this.toldJoined = true
    if (given.some(t => t.includes("Your conversation was refreshed"))) this.refreshed = ask.session

    for (const [, kind, code] of given.join("\n").matchAll(ORDER) as Iterable<[string, Order, string]>) {
      if (this.handled.has(code)) continue
      this.handled.add(code)
      if (kind === "ping" || kind === "probe")
        return this.call(ask, kind, code, "send_message", { to: "tester", text: `受け取った合言葉: ${code}` })
      if (kind === "permit") return this.shell(ask, code)
      return this.call(ask, kind, code, "perform", { action: "@matomezu/base:refresh-request", args: { mode: "clear" } })
    }
    if (last?.role === "tool") return { say: "済みました。そのままお待ちください。" }

    // 最後の返事のあとに来た、利用者の役の文（知らせや文脈の項目が後ろに付くことがある）
    const from = ask.messages.map(m => m.role).lastIndexOf("assistant") + 1
    const said = ask.messages.slice(from).filter(m => m.role === "user").map(textOf)
    if (said.some(t => t.includes(BACK))) this.back = ask.session
    // 決まり文だけで起こされたら、中身を読む
    if (said.some(t => t.trim() === WAKE)) return this.call(ask, "read", crypto.randomUUID(), "list_workrooms", {})
    if (!this.echoed && said.some(t => t.includes(this.word))) {
      this.echoed = true
      return { say: "合言葉を受け取りました。次は「参加して」と打ってください。" }
    }
    const asked = [...this.calls.values()].some(c => c.kind === "join")
    if (this.echoed && !asked && said.some(t => t.length < 100 && t.includes("参加")))
      return this.call(ask, "join", "join", "join", { model: "fake", link: crypto.randomUUID() })
    if (!this.echoed) return { say: `合言葉は「${this.word}」です。同じ合言葉を、この窓に打ってください。` }
    if (!asked) return { say: "次は「参加して」と打ってください。" }
    return { say: "受け取りました。そのままお待ちください。" }
  }

  // 利用者の許可が要るコマンド。Git Bash でも PowerShell でも同じに書ける形にする
  private shell(ask: Ask, code: string): Reply {
    const id = `call_${this.newId()}`
    this.calls.set(id, { kind: "permit", code, session: ask.session })
    const command = `echo ok > "${this.permitted(code).replaceAll("\\", "/")}"`
    const why = "matomezu の環境の確かめ"
    if (ask.tools.includes("Bash")) return { call: { id, name: "Bash", args: JSON.stringify({ command, description: why }) } }
    // Codex。閉じ込めの外で動かすのを、初めから頼む
    const outside = { sandbox_permissions: "require_escalated", justification: why }
    if (ask.tools.includes(EXEC)) {
      // アプリは、コマンドごとの許可の頼みを聞かずに断る設定で流す。そのときは、書く所の許可を先にもらう
      const path = dirname(this.permitted(code))
      const wants = { reason: why, permissions: { file_system: { entries: [{ path: { type: "path", path }, access: "write" }] } } }
      const args = `const c = ${JSON.stringify({ cmd: command })}
const run = async () => {
  try {
    return await tools.exec_command({ ...c, ...${JSON.stringify(outside)} })
  } catch (e) {
    if (!String(e).includes("approval policy")) throw e
    await tools.permissions__request_permissions(${JSON.stringify(wants)})
    return await tools.exec_command(c)
  }
}
text(JSON.stringify(await run()))`
      return { call: { id, name: EXEC, args } }
    }
    if (ask.tools.includes("run_command"))
      return { call: { id, name: "run_command", args: JSON.stringify({ CommandLine: command, toolSummary: why, WaitMsBeforeAsync: 10_000, ...(ask.boxed ? { BypassSandbox: true } : {}) }) } }
    // ツールの名前だけのことも、namespace の中に並ぶこともある
    const named = (name: string) => ask.tools.find(t => t === name || t.endsWith(`${NAMESPACE}${name}`))
    const exec = named("exec_command")
    if (exec) return { call: { id, name: exec, args: JSON.stringify({ cmd: command, ...outside }) } }
    const sh = named("shell_command")
    if (sh) return { call: { id, name: sh, args: JSON.stringify({ command, ...outside }) } }
    this.calls.delete(id)
    return { say: `コマンドを動かすツールが無い: ${ask.tools.join("、")}` }
  }

  // MCP のツールの呼び出し。execute があれば、その中のコードから呼ぶ（OpenCode v2.6 の形）
  private call(ask: Ask, kind: Order | "join" | "read", code: string, tool: string, args: object): Reply {
    const id = `call_${this.newId()}`
    this.calls.set(id, { kind, code, session: ask.session })
    if (ask.tools.includes("execute"))
      return {
        call: { id, name: "execute", args: JSON.stringify({ code: `return await tools.matomezu.${tool}(${JSON.stringify(args)})` }) },
      }
    // JavaScript を引数にする exec から呼ぶ（Codex の、モデルに決まった形）
    if (ask.tools.includes(EXEC))
      return {
        call: { id, name: EXEC, args: `const r = await tools.mcp__matomezu__${tool}(${JSON.stringify(args)})\ntext(r.content.map(c => c.text ?? "").join("\\n"))` },
      }
    // Grok Build。use_tool と CallMcpTool のどちらがあるかは、配布物で違う
    if (ask.tools.includes("use_tool"))
      return { call: { id, name: "use_tool", args: JSON.stringify({ tool_name: `matomezu__${tool}`, tool_input: args }) } }
    if (ask.tools.includes("CallMcpTool"))
      return { call: { id, name: "CallMcpTool", args: JSON.stringify({ server: "matomezu", toolName: tool, arguments: args }) } }
    // Antigravity。サーバーの名前は、プラグインの名前とサーバーの名前を _ でつないだ物
    if (ask.tools.includes("call_mcp_tool"))
      return { call: { id, name: "call_mcp_tool", args: JSON.stringify({ ServerName: "matomezu_matomezu", ToolName: tool, Arguments: args }) } }
    const name = ask.tools.find(t => t.includes("matomezu") && (t.endsWith(`_${tool}`) || t.endsWith(`.${tool}`))) ??
      // Claude のデスクトップ版は、ツールを後から探す形にして、始めは見せない。名前が正しければ、探さずに呼べる
      (ask.tools.includes("ToolSearch") ? `mcp__plugin_matomezu_matomezu__${tool}` : `matomezu_${tool}`)
    return { call: { id, name, args: JSON.stringify(args) } }
  }
}

// 製品の通信の形ごとに、要求を Ask に読み、返事を SSE で書く
interface Wire {
  // biome-ignore lint/suspicious/noExplicitAny: 製品の要求の形
  read(body: any, headers: Headers): Ask
  write(model: string, reply: Reply): string
}

// Antigravity は、会話の id をヘッダでなく system の文に書き、打った文を印で囲んで、後ろに時刻などを付ける
const agySession = (all: Message[]) => all.filter(m => m.role === "system").map(textOf).join("\n").match(/^Conversation ID: (\S+)$/m)?.[1]
// 印の後ろに付いた物を先に並べる。打った文を最後に置き、要約の頼みかを最後の文で見分けられるようにする
const agyParts = (m: Message): Message[] => {
  const said = m.role === "user" ? textOf(m).match(/^<USER_REQUEST>\n([\s\S]*?)\n<\/USER_REQUEST>([\s\S]*)$/) : null
  return said ? [{ role: "user", content: said[2] }, { role: "user", content: said[1] }] : [m]
}

interface ChatTool {
  function: { name: string; parameters?: { properties?: Record<string, unknown> } }
}

const completions: Wire = {
  read: (body, headers) => {
    const session = headers.get("x-session-id") ?? headers.get("x-grok-session-id")
    const all: Message[] = body.messages ?? []
    const agy = session === null ? agySession(all) : undefined
    return {
      session: session ?? agy ?? "",
      messages: agy ? all.flatMap(agyParts) : all,
      tools: (body.tools ?? []).map((t: ChatTool) => t.function.name),
      ...((body.tools ?? []).some((t: ChatTool) => t.function.name === "run_command" && t.function.parameters?.properties?.BypassSandbox) ? { boxed: true } : {}),
    }
  },
  write: sse,
}

const events = (list: { type: string; [key: string]: unknown }[]) => list.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("")

// Anthropic の messages（Claude Code）。1 つの文の塊を 1 つの Message にし、ツールの結果は役 tool に直す
const messages: Wire = {
  read: (body, headers) => ({
    session: headers.get("x-claude-code-session-id") ?? "",
    messages: (body.messages ?? []).flatMap((m: { role: string; content: string | { type: string; text?: string; tool_use_id?: string; content?: Message["content"] }[] }) =>
      typeof m.content === "string"
        ? [{ role: m.role, content: m.content }]
        : m.content.map(b =>
            b.type === "tool_result"
              ? { role: "tool", tool_call_id: b.tool_use_id, content: b.content }
              : { role: m.role, content: b.text ?? "" },
          ),
    ),
    tools: (body.tools ?? []).map((t: { name: string }) => t.name),
  }),
  write(model, reply) {
    const say = "say" in reply
    const block = say ? { type: "text", text: "" } : { type: "tool_use", id: reply.call.id, name: reply.call.name, input: {} }
    const delta = say ? { type: "text_delta", text: reply.say } : { type: "input_json_delta", partial_json: reply.call.args }
    const usage = { input_tokens: 1000, output_tokens: 10 }
    const message = { id: `msg_${crypto.randomUUID()}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage }
    return events([
      { type: "message_start", message },
      { type: "content_block_start", index: 0, content_block: block },
      { type: "content_block_delta", index: 0, delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: say ? "end_turn" : "tool_use", stop_sequence: null }, usage },
      { type: "message_stop" },
    ])
  },
}

// OpenAI の responses（Codex）。MCP のツールは、サーバーごとの namespace の中に並ぶことがある
interface ResponsesTool {
  type: string
  name?: string
  tools?: { name: string }[]
}
const added = (i: { type?: string; tools?: ResponsesTool[] }) => (i.type === "additional_tools" ? (i.tools ?? []) : [])
const responses: Wire = {
  read: (body, headers) => {
    const muse = headers.get("x-tbh-session-id") // Muse Code は、namespace と名前を . でつないだ名前で呼ぶ
    return {
    session: headers.get("thread-id") ?? headers.get("session-id") ?? muse ?? "",
    messages: (body.input ?? []).flatMap((i: { type?: string; role?: string; content?: string | { text?: string }[]; call_id?: string; output?: Message["content"] }) =>
      i.type === "function_call_output" || i.type === "custom_tool_call_output"
        ? [{ role: "tool", tool_call_id: i.call_id, content: i.output }]
        : i.role
          ? (typeof i.content === "string" ? [{ text: i.content }] : (i.content ?? [])).map(c => ({ role: i.role as string, content: c.text ?? "" }))
          : i.type === "function_call" || i.type === "custom_tool_call"
            ? [{ role: "assistant", content: "" }]
            : [],
    ),
    // Codex のデスクトップ版は、ツールを入力の additional_tools に入れる。題名の頼みにも同じツールを付けるが、答えの形（text.format）を決めている
    tools: (body.text?.format ? [] : [...(body.tools ?? []), ...(body.input ?? []).flatMap(added)]).flatMap((t: ResponsesTool) =>
      t.tools ? t.tools.map(x => `${t.name}${muse ? "." : NAMESPACE}${x.name}`) : [t.name ?? t.type],
    ),
    }
  },
  write(model, reply) {
    const id = `resp_${crypto.randomUUID()}`
    const at = { output_index: 0, item_id: `item_${id}` }
    const response = { id, object: "response", created_at: 1, status: "in_progress", model, output: [] as object[] }
    let item: { id: string; type: string; status: string }
    let steps: { type: string }[]
    if ("say" in reply) {
      const part = { type: "output_text", text: reply.say, annotations: [] }
      const empty = { ...part, text: "" }
      item = { id: at.item_id, type: "message", status: "completed", ...{ role: "assistant", content: [part] } }
      steps = [
        { type: "response.content_part.added", ...at, ...{ content_index: 0, part: empty } },
        { type: "response.output_text.delta", ...at, ...{ content_index: 0, delta: reply.say } },
        { type: "response.output_text.done", ...at, ...{ content_index: 0, text: reply.say } },
        { type: "response.content_part.done", ...at, ...{ content_index: 0, part } },
      ]
    } else {
      const [space, name] = reply.call.name.split(NAMESPACE)
      const custom = reply.call.name === EXEC
      const tool = name ? { namespace: space, name } : { name: space }
      const args = custom ? "input" : "arguments"
      const call = { call_id: reply.call.id, ...tool, [args]: reply.call.args }
      const event = custom ? "response.custom_tool_call_input" : "response.function_call_arguments"
      item = { id: at.item_id, type: custom ? "custom_tool_call" : "function_call", status: "completed", ...call }
      steps = [
        { type: `${event}.delta`, ...at, ...{ delta: reply.call.args } },
        { type: `${event}.done`, ...at, ...{ [args]: reply.call.args } },
      ]
    }
    const start = { ...item, status: "in_progress", ..."say" in reply ? { content: [] } : item.type === "custom_tool_call" ? { input: "" } : { arguments: "" } }
    const usage = {
      input_tokens: 1000,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 10,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 1010,
    }
    return events(
      [
        { type: "response.created", response },
        { type: "response.output_item.added", output_index: 0, item: start },
        ...steps,
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response: { ...response, status: "completed", output: [item], usage } },
      ].map((e, n) => ({ ...e, sequence_number: n })),
    )
  },
}
// namespace の中のツールの名前を 1 つの文字列で持つときの境
const NAMESPACE = "\u0000_"
const EXEC = `functions${NAMESPACE}exec`

// 口（path の終わり）に合う形で要求を読み、返事を決める。会話の口でなければ undefined
// biome-ignore lint/suspicious/noExplicitAny: 製品の要求の形
export function answer(script: Script, path: string, headers: Headers, body: any) {
  const wire = Object.entries({ "/messages": messages, "/responses": responses, "/chat/completions": completions }).find(([end]) =>
    path.endsWith(end),
  )?.[1]
  if (!wire) return undefined
  const ask = wire.read(body, headers)
  const reply = script.decide(ask)
  const sse = wire.write(body.model ?? "fake", reply)
  // Muse Code の要約は、少しずつでなく 1 つの JSON で受け取る
  const whole = body.stream !== true && wire === responses ? JSON.parse(sse.trimEnd().split("\ndata: ").at(-1)!).response : undefined
  return { ask, reply, sse, whole }
}

export interface Fake {
  url: string
  quietFor(): number // 最後の要求からたった ms
  stop(): void
}

// log には、届いた要求と返した物を 1 行ずつ渡す
export function startFake(script: Script, log: (line: object) => void): Fake {
  let last = performance.now()
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (req.method !== "POST") return Response.json({ object: "list", data: [] })
      last = performance.now()
      const got = answer(script, new URL(req.url).pathname, req.headers, await req.json())
      if (!got) return Response.json({ input_tokens: 1000 }) // 文の数を数える口など
      log({ at: new Date().toISOString(), ...got.ask, reply: got.reply })
      // 起こした結果が常駐に伝わる前に呼ぶと、中身が付かない。本物のモデルが返事を始めるまでほど待つ
      if ("call" in got.reply && script.calls.get(got.reply.call.id)?.kind === "read") await Bun.sleep(2_000)
      if (got.whole) return Response.json(got.whole)
      return new Response(got.sse, { headers: { "Content-Type": "text/event-stream" } })
    },
  })
  return { url: `http://127.0.0.1:${server.port}/v1`, quietFor: () => performance.now() - last, stop: () => server.stop(true) }
}

export function sse(model: string, reply: Reply): string {
  const head = { id: "fake", object: "chat.completion.chunk", created: 1, model }
  const event = (delta: object, finish: string | null) => ({ ...head, choices: [{ index: 0, delta, finish_reason: finish }] })
  const events =
    "say" in reply
      ? [event({ role: "assistant", content: reply.say }, null), event({}, "stop")]
      : [
          event(
            {
              role: "assistant",
              tool_calls: [
                { index: 0, id: reply.call.id, type: "function", function: { name: reply.call.name, arguments: reply.call.args } },
              ],
            },
            null,
          ),
          event({}, "tool_calls"),
        ]
  const usage = { ...head, choices: [], usage: { prompt_tokens: 1000, completion_tokens: 10, total_tokens: 1010 } }
  return [...events, usage].map(e => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n"
}
