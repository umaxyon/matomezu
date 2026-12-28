// 偽のモデル: OpenAI 互換の口（SSE）で、決まった返事とツールの呼び出しだけを返す。何を返すかは Script が決め、道具（run.ts）が見た事を読む。
// 確かめるのは配線（MCP・フック・知らせ）だけ。モデルが自分で参加の仕方を見つけられるかは、本物のモデルで見る

export interface Message {
  role: string
  content?: string | { text?: string }[] | null
  tool_call_id?: string
}
export interface Ask {
  session: string
  messages: Message[]
  tools: string[]
}
export type Reply = { say: string } | { call: { id: string; name: string; args: string } }

type Order = "ping" | "clear" | "probe"
const ORDER = /\[\[(ping|clear|probe):([0-9a-z]+)\]\]/g

// 送り手の役が、偽のモデルにさせる事を知らせの文に入れる印
export const order = (kind: Order, code: string): string => `[[${kind}:${code}]]`

export const textOf = (m: Message): string =>
  typeof m.content === "string" ? m.content : (m.content ?? []).map(p => p.text ?? "").join("\n")

// 参加の文に入る、ワークルームの名前の行（web/src/plugins/base の参加の文と、eval/follow の User の名前）
const JOINED = "Workroom name: dev_work"

// 開き直した窓に、人に打ってもらう文（窓が前の会話を出したかを見る）
export const BACK = "もどりました"

export class Script {
  readonly calls = new Map<string, { kind: Order | "join"; code: string; session: string; result?: string }>()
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
    if (ask.tools.length === 0) return { say: "matomezu の環境の確かめ" } // 会話の題名など
    const last = ask.messages.at(-1)
    if (last?.role === "user" && /^\s*(You MUST summarize|Create a (detailed )?summary)/i.test(textOf(last))) {
      this.summaries++
      return { say: "## Objective\n- matomezu の環境を確かめている\n\n## Work State\n- Active: 知らせを待っている" }
    }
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
      return this.call(ask, kind, code, "perform", { action: "@matomezu/base:refresh-request", args: { mode: "clear" } })
    }
    if (last?.role === "tool") return { say: "済みました。そのままお待ちください。" }

    // 最後の返事のあとに来た、利用者の役の文（知らせや文脈の項目が後ろに付くことがある）
    const from = ask.messages.map(m => m.role).lastIndexOf("assistant") + 1
    const said = ask.messages.slice(from).filter(m => m.role === "user").map(textOf)
    if (said.some(t => t.includes(BACK))) this.back = ask.session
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

  // MCP のツールの呼び出し。execute があれば、その中のコードから呼ぶ（OpenCode v2.6 の形）
  private call(ask: Ask, kind: Order | "join", code: string, tool: string, args: object): Reply {
    const id = `call_${this.newId()}`
    this.calls.set(id, { kind, code, session: ask.session })
    if (ask.tools.includes("execute"))
      return {
        call: { id, name: "execute", args: JSON.stringify({ code: `return await tools.matomezu.${tool}(${JSON.stringify(args)})` }) },
      }
    const name = ask.tools.find(t => t.startsWith("matomezu") && t.endsWith(`_${tool}`)) ?? `matomezu_${tool}`
    return { call: { id, name, args: JSON.stringify(args) } }
  }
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
      const body = (await req.json()) as { model?: string; messages?: Message[]; tools?: { function: { name: string } }[] }
      const ask: Ask = {
        session: req.headers.get("x-session-id") ?? "",
        messages: body.messages ?? [],
        tools: (body.tools ?? []).map(t => t.function.name),
      }
      const reply = script.decide(ask)
      log({ at: new Date().toISOString(), ...ask, reply })
      return new Response(sse(body.model ?? "fake", reply), { headers: { "Content-Type": "text/event-stream" } })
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
