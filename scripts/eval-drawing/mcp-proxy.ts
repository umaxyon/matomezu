// 描き方の指針を比べる道具の、MCP の間に入る物: AI のプログラムからの tools/call に、セッション id を _meta.sessionId で添えて matomezu の MCP に渡す。
// セッション id をフックで結ぶ AI のプログラム（Claude Code）を、フックなしの 1 回の起動で使うため（join でセッション id を運ぶと、受け入れた時点で準備中でない）
//   bun mcp-proxy.ts <セッション id> <matomezu の MCP のコマンド...>

const [session, ...cmd] = process.argv.slice(2)
if (!session || cmd.length === 0) process.exit(2)
const child = Bun.spawn(cmd, { stdin: "pipe", stdout: "inherit", stderr: "inherit" })

const withSession = (line: string): string => {
  try {
    const m = JSON.parse(line) as { method?: string; params?: { _meta?: Record<string, unknown> } }
    if (m.method !== "tools/call" || !m.params) return line
    m.params._meta = { ...m.params._meta, sessionId: session }
    return JSON.stringify(m)
  } catch {
    return line
  }
}

let rest = ""
const dec = new TextDecoder()
for await (const chunk of Bun.stdin.stream()) {
  rest += dec.decode(chunk)
  const lines = rest.split("\n")
  rest = lines.pop() ?? ""
  for (const line of lines) child.stdin.write(`${withSession(line)}\n`)
  child.stdin.flush()
}
if (rest) child.stdin.write(withSession(rest))
child.stdin.end()
process.exit(await child.exited)

export {}
