// プラグインの写しに、中身から決まる印を書く: Claude Code のプラグインの行の印（stampPlugin）と、Codex のプラグインの版（withContentVersion）。
//
// Claude Code のプラグインの写しに、中身の印を書く（開発のテスター（main-rebuild.ts の rebuild） と、リリースの包みの npm-pack.ts が使う。git の中のファイルには書かない）。
// 動いている会話は、起動したときの hooks.json の行と mcp-claude-code.json の引数を持ち続けるので、話しかけのフックがその行の印を、今入っているプラグインの印と比べて、
// 会話が読み込んだプラグインの古さを知る（clients/claude-code/program/stamp.go）。
// reload は /reload-plugins で入る分（monitors/ と program/ のほかのファイルと、入れる本体の印 build）の印。mcp-claude-code.json の matomezu mcp の引数にも書くので、
// 変われば /reload-plugins が MCP のプロセスを新しい本体で立て直す。restart は monitors/ の印（monitor は起動し直さないと入らない）。
// program/ は Go のパッケージで本体に組み込まれる（本体の変わりは build に入る）
import { createHash } from "node:crypto"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export interface PluginStamps {
  reload: string
  restart: string
}

// 印の引数の名前（stamp.go の ReloadStampFlag・RestartStampFlag と同じ。テストが見張る）。値は --名前=値 の 1 語で書く
// （その引数を知らない古い本体が、値を位置引数と取り違えずに読み飛ばせるように）
export const RELOAD_FLAG = "--reload-stamp"
export const RESTART_FLAG = "--restart-stamp"
// 印に入れない一番上のフォルダ（Go のパッケージ）と、restart の印に入れるフォルダ
const SKIPPED = new Set(["program"])
const RESTART_DIRS = new Set(["monitors"])
// 印を書くファイル（印を外した中身で数える）
const HOOKS = "hooks/hooks.json"
const MCP = "mcp-claude-code.json"

// files は、dir の下のファイルの相対パス（/ で区切る。並びは決まった順）
function files(dir: string, under = ""): string[] {
  return readdirSync(join(dir, under), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap(e => {
      const rel = under === "" ? e.name : `${under}/${e.name}`
      return e.isDirectory() ? files(dir, rel) : e.isFile() ? [rel] : []
    })
}

// withContentVersion は、Codex のプラグインの写し dir の plugin.json（dir からの相対が manifest）の中身を、版を「書いてある版+中身の印」に替えて返す。
// Codex はフォルダの中身が 1 つでも変わると、利用者が承認し直すまでフックを止めるので、本体の版は書かない（中身が同じなら、どのリリースでも同じ版で、同じ中身になる）
export function withContentVersion(dir: string, manifest: string): string {
  const j = JSON.parse(readFileSync(join(dir, manifest), "utf8")) as { version: string }
  const base = j.version.split("+")[0]
  const h = createHash("sha256")
  for (const rel of files(dir)) {
    h.update(`${rel}\0`)
    h.update(rel === manifest ? JSON.stringify({ ...j, version: base }) : readFileSync(join(dir, rel)))
    h.update("\0")
  }
  j.version = `${base}+${h.digest("hex").slice(0, 12)}`
  return `${JSON.stringify(j, null, 2)}\n`
}

// withoutFlag は、引数の並び args から、値を取る引数 flag とその値を外す
const withoutFlag = (args: string[], flag: string) =>
  args.flatMap((a, i) => (a === flag || args[i - 1] === flag || a.startsWith(`${flag}=`) ? [] : [a]))

// promptHook は、hooks.json の行 command が、印を受ける話しかけのフック（matomezu claude-code hook prompt）か
const promptHook = (command: string) => /\bclaude-code hook prompt\b/.test(command)

// stampHooks は、hooks.json の中身 text の話しかけのフックの行に、印を書く（前の印は外す）。stamps が無ければ外すだけ
export function stampHooks(text: string, stamps?: PluginStamps): string {
  const file = JSON.parse(text) as { hooks?: Record<string, { hooks?: { command?: string }[] }[]> }
  for (const group of file.hooks?.UserPromptSubmit ?? [])
    for (const h of group.hooks ?? []) {
      if (typeof h.command !== "string" || !promptHook(h.command)) continue
      const args = withoutFlag(withoutFlag(h.command.split(/\s+/).filter(Boolean), RELOAD_FLAG), RESTART_FLAG)
      if (stamps) args.push(`${RELOAD_FLAG}=${stamps.reload}`, `${RESTART_FLAG}=${stamps.restart}`)
      h.command = args.join(" ")
    }
  return `${JSON.stringify(file, null, 2)}\n`
}

// stampMcp は、mcp-claude-code.json の中身 text の matomezu の MCP の引数に、reload の印を書く（前の印は外す）。stamps が無ければ外すだけ
export function stampMcp(text: string, stamps?: PluginStamps): string {
  const file = JSON.parse(text) as { mcpServers?: Record<string, { args?: string[] }> }
  const server = file.mcpServers?.matomezu
  if (server?.args) {
    const args = withoutFlag(server.args, RELOAD_FLAG)
    if (stamps) args.push(`${RELOAD_FLAG}=${stamps.reload}`)
    server.args = args
  }
  return `${JSON.stringify(file, null, 2)}\n`
}

// unstamped は、プラグインのファイル rel の、印を外した中身（印を数えるとき。何度書いても同じ印になるように）
function unstamped(dir: string, rel: string): string | Buffer {
  const data = readFileSync(join(dir, rel))
  if (rel === HOOKS) return stampHooks(data.toString("utf8"))
  if (rel === MCP) return stampMcp(data.toString("utf8"))
  return data
}

// pluginStamps は、プラグインのフォルダ dir と、入れる本体の印 build（開発は実行ファイルの中身、リリースは版）から決まる印
export function pluginStamps(dir: string, build: string): PluginStamps {
  const reload = createHash("sha256")
  const restart = createHash("sha256")
  for (const rel of files(dir)) {
    const top = rel.split("/")[0] ?? ""
    if (SKIPPED.has(top)) continue
    const h = RESTART_DIRS.has(top) ? restart : reload
    h.update(`${rel}\0`)
    h.update(unstamped(dir, rel))
    h.update("\0")
  }
  reload.update(`build\0${build}`)
  return { reload: reload.digest("hex").slice(0, 16), restart: restart.digest("hex").slice(0, 16) }
}

// stampPlugin は、プラグインの写し dir の hooks.json と mcp-claude-code.json に印を書き、書いた印を返す（使われていない写しに書く。使われている所へは、書いたあとで移す）
export function stampPlugin(dir: string, build: string): PluginStamps {
  const stamps = pluginStamps(dir, build)
  writeFileSync(join(dir, HOOKS), stampHooks(readFileSync(join(dir, HOOKS), "utf8"), stamps))
  writeFileSync(join(dir, MCP), stampMcp(readFileSync(join(dir, MCP), "utf8"), stamps))
  return stamps
}
