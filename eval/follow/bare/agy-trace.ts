// CLI の step_index と直後の応答を対応させる。複数呼び出しの対応が曖昧なときは採点を保留する。
import { lines } from "./records"

export function agyTrace(file: string, index: number) {
  const result: object[] = []
  const pending: { id: string; tool: string; target?: string; action?: string; params?: boolean }[] = []
  let lastEnd = 0
  const checkPending = () => {
    if (pending.some(p => ["perform", "send_message", "read_records", "read_folder"].includes(p.tool)))
      result.push({ timestamp: new Date(lastEnd), type: "ambiguous" })
  }
  // ファイルに退避された長い返答には種類がない。先に同じ組の識別できる返答を突き合わせる。
  const rows = lines(file)
  const saved = (content: string) => /^The output was large and was saved to:/m.test(content)
  for (let i = 0; i < rows.length;) {
    if (rows[i].type !== "GENERIC") { i++; continue }
    const start = i
    while (rows[i]?.type === "GENERIC") i++
    const group = rows.slice(start, i).sort((a, b) => Number(saved(a.content)) - Number(saved(b.content)))
    rows.splice(start, group.length, ...group)
  }
  for (const [position, row] of rows.entries()) {
    const timestamp = row.created_at
    if (row.type === "PLANNER_RESPONSE") {
      checkPending()
      pending.length = 0
      const content = []
      for (const call of row.tool_calls ?? []) {
        const id: string = index + "/" + row.step_index + "/" + content.length
        const mcp = call.name === "call_mcp_tool" && call.args?.ServerName === "matomezu_matomezu"
        const args = call.args?.Arguments
        pending.push({ id, tool: mcp ? call.args.ToolName : call.name, action: args?.action, params: args?.params !== undefined, target: args?.folder ?? args?.id ?? args?.book ?? args?.page })
        content.push({ type: "tool_use", id, name: mcp ? call.args.ToolName : call.name === "run_command" ? "shell" : call.name,
          input: mcp ? call.args.Arguments : call.args })
      }
      // 同秒の次のターンは直前の返答より後。時計の逆行は補正しない。
      const start = Date.parse(timestamp)
      const at = Math.floor(start / 1000) === Math.floor(lastEnd / 1000) ? new Date(lastEnd) : timestamp
      result.push({ type: "assistant", timestamp: at, message: { model: row.model, content } })
    } else if (row.type === "GENERIC" && pending.length) {
      const content = String(row.content ?? "")
      const completed = Date.parse(/Completed At: (.*)/.exec(content)?.[1] ?? timestamp)
      const text = content.replace(/^Created At: [^\n]*\nCompleted At: [^\n]*\n/, "")
      // CLI は応答に呼び出し ID を残さない。並行時は返答の種類と対象 ID を照合する。
      let which = 0
      if (pending.length > 1) {
        const body = lines(text)[0]
        const same = (id: unknown, target?: string) => typeof id === "string" && (!target || id === target || id.slice(0, 8) === target)
        const matches = pending.filter(p => {
          switch (p.tool) {
            case "read_file": return /^Showing lines /.test(text)
            case "run_command": return /^Command /.test(text)
            case "read_folder": return text.startsWith("no such folder") || same(body?.id, p.target ?? "library-home")
            case "read_records": return same(body?.record?.id, p.target)
            case "read_book": return text.includes('"book":{') && !!p.target && text.includes(p.target)
            case "read_page": return text.includes('"page":{') && !!p.target && text.includes(p.target)
            case "actions": return /^\{"(?:actions|plugins|items|subjects|corrected)"/.test(text)
            case "list_workrooms": return body?.ok === true && Array.isArray(body.workrooms)
            case "list_books": return text.startsWith('{"books":')
            case "send_message": return text.includes('"queued":') || text.startsWith("bad-args: send_message ")
            case "perform":
              if (text.startsWith("bad-args: perform does not take params")) return p.params
              if (text.startsWith("bad-args: note:") || text.trim() === "{}")
                return p.action === "@matomezu/base:note-read" && pending.every(q =>
                  q.tool === "perform" && (q.action === p.action || q.action === "@matomezu/taskboard:ticket-complete"))
              return false
            default: return false
          }
        })
        // 残り全件が同じ引数で同じ拒否を受けた場合だけ、どの呼び出しも拒否と確定できる。
        const refusedAll = matches.length === pending.length && text.startsWith("bad-args: perform does not take params")
          && pending.every((_, i) => {
            const reply = rows[position + i]
            return reply?.type === "GENERIC" && reply.content?.split("\n").slice(2).join("\n") === text
          })
        if (refusedAll || matches.length === 1 || matches.length && matches.every(p => p.tool === "read_file")) which = pending.indexOf(matches[0]!)
        else if (pending.some(p => ["read_folder","read_records","perform","send_message"].includes(p.tool))) result.push({ timestamp, type: "ambiguous" })
      }
      const entry = pending.splice(which, 1)[0]!
      if (saved(text) && ["perform", "read_folder", "read_records", "send_message"].includes(entry.tool))
        result.push({ timestamp, type: "ambiguous" })
      // 完了時刻は秒単位。呼び出しの終端はその秒の末尾まで。
      lastEnd = Math.max(lastEnd, completed + 999)
      result.push({ type: "user", timestamp: new Date(completed + 999), message: { content: [
        { type: "tool_result", tool_use_id: entry.id, content: text, is_error: row.status !== "DONE" },
      ] } })
    } else if (row.type === "USER_INPUT" || row.type === "SYSTEM_MESSAGE") {
      result.push({ type: "user", timestamp, message: { content: row.content } })
    }
  }
  checkPending()
  return result.map(r => JSON.stringify(r)).join("\n")
}
