// tmux の無い OS で、端末の画面を裏で開いておくプログラム（tool/terminal-window.ts が起動する）。画面を読む・打つ頼みを、この機械の中だけの口で受ける
// bun pty.ts <口の番号と合言葉を書くファイル> <会話のフォルダ> <コマンド> <引数…>
import { rmSync, writeFileSync } from "node:fs"
import { Terminal } from "@xterm/headless"

const [at = "", cwd = "", ...cmd] = process.argv.slice(2)
const [cols, rows] = [140, 40]
const screen = new Terminal({ cols, rows, allowProposedApi: true })
const p = Bun.spawn(cmd, { cwd, terminal: { cols, rows, data: (_, data) => screen.write(data) } })
// 端末への問い合わせ（カーソルの位置・端末の種類）に、本物の端末と同じに答える
screen.onData(answer => p.terminal?.write(answer))

const lines = (): string => {
  const { active } = screen.buffer
  return Array.from({ length: rows }, (_, i) => active.getLine(active.baseY + i)?.translateToString(true) ?? "").join("\n")
}
const key = crypto.randomUUID()
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async req => {
    if (req.headers.get("Authorization") !== key) return new Response(null, { status: 403 })
    if (req.method === "POST") p.terminal?.write(await req.text())
    await new Promise<void>(done => screen.write("", done)) // 届いた分を書き終えてから読む
    return new Response(lines())
  },
})
writeFileSync(at, `${server.port} ${key}`, { mode: 0o600 })
const code = await p.exited
rmSync(at, { force: true })
await new Promise<void>(done => screen.write("", done))
console.log(`終了コード ${code}。最後の画面:\n${lines().trimEnd()}`)
await server.stop() // 受けた頼みには答えてから終わる
process.exit(code)
