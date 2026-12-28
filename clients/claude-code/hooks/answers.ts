// mod が、ツールの使用の許可の問いに利用者が答えて許したことを、そのツールが動き出す前に常駐に知らせる（register.ts が使う）。
// Claude Code のフックには、許したときの物が無い（断ったときは Interrupt が来る。PostToolUse はツールが終わってから）。
// 鳥の許可待ちの印を、長く動くツールの間ずっと出したままにしないため。
// tool.check で問いになった（ask）呼び出しを覚え、その呼び出しが tool.run に来たら（許されて動き出す）、PermissionRequest のフックと同じ形の入力で
// matomezu claude-code hook context-use に渡す（イベント名は PermissionAnswered。常駐は、同じツールの名前と入力から作った鍵で、その問いの印を下ろす）

// Asked は、問いになったツールの呼び出し: ツールの名前・入力・サブエージェントの id（PermissionRequest のフックの tool_name・tool_input・agent_id に当たる）
export type Asked = { tool: string; input: unknown; agentId?: string | undefined }

// ANSWERED_EVENT は、常駐に渡すフックの入力のイベント名（clients/agenthook の PermissionAnsweredName）
export const ANSWERED_EVENT = "PermissionAnswered"

// Answers は、問いになって、まだ動き出していない呼び出し（ツールの呼び出しの id ごと）
export class Answers {
  private asked = new Map<string, Asked>()

  // checked は、呼び出し id の許可の判定 decision を受ける（問いになった物だけ覚える。id の無い物は、$.tool.check の問い合わせなどで、呼び出しでない）
  checked(id: string | undefined, decision: string, call: Asked) {
    if (id !== undefined && decision === "ask") this.asked.set(id, call)
  }

  // ran は、呼び出し id が動き出すので、問いになっていたならその呼び出しを返して忘れる（問いにならなかった物は undefined）
  ran(id: string | undefined): Asked | undefined {
    if (id === undefined) return undefined
    const call = this.asked.get(id)
    this.asked.delete(id)
    return call
  }

  // forget は、断られた・中断して動き出さなかった呼び出しを忘れる（ターンの終わりに呼ぶ）
  forget() {
    this.asked.clear()
  }
}

// answeredInput は、会話 session（会話の記録は transcript。無ければ空）の呼び出し call が許されたことの、フックの入力の JSON
// （matomezu claude-code hook context-use の標準入力）。会話の記録を添えるのは、ANSWERED_EVENT を知らない古い matomezu が、
// 知らないフックとして記録からコンテキストの量を読めるように（読めないと、量が分からないと常駐に送り、コンテキストの棒が消える）
export function answeredInput(session: string, transcript: string, call: Asked): string {
  return JSON.stringify({
    session_id: session,
    ...(transcript === "" ? {} : { transcript_path: transcript }),
    hook_event_name: ANSWERED_EVENT,
    tool_name: call.tool,
    tool_input: call.input,
    ...(call.agentId === undefined ? {} : { agent_id: call.agentId }),
  })
}
