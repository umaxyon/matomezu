import { expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { notGoPackage } from "../../scripts/plugin-copy"
import { pluginStamps, RELOAD_FLAG, RESTART_FLAG, stampPlugin, withContentVersion } from "../../scripts/plugin-stamp"

const copy = () => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-stamp-"))
  cpSync("clients/claude-code", dir, { recursive: true })
  return dir
}

// 話しかけのフックの行と MCP の引数に印を書き、書き直しても同じ印になる。monitor の変わりは restart の印だけ、本体の変わりは reload の印だけを変える
test("stampPlugin writes the stamps the hook reads", () => {
  const dir = copy()
  const s = stampPlugin(dir, "b1")
  const hooks = readFileSync(join(dir, "hooks/hooks.json"), "utf8")
  expect(hooks).toContain(
    `hook prompt --refreshable --refresh=clear,compact --reloadable --reload-stamp=${s.reload} --restart-stamp=${s.restart}"`,
  )
  expect(JSON.parse(readFileSync(join(dir, "mcp-claude-code.json"), "utf8")).mcpServers.matomezu.args).toEqual([
    "claude-code",
    "mcp",
    `--reload-stamp=${s.reload}`,
  ])
  expect(stampPlugin(dir, "b1")).toEqual(s)
  expect(readFileSync(join(dir, "hooks/hooks.json"), "utf8")).toBe(hooks)

  const other = pluginStamps(dir, "b2")
  expect(other.reload).not.toBe(s.reload)
  expect(other.restart).toBe(s.restart)
  const monitors = join(dir, "monitors/monitors.json")
  writeFileSync(monitors, `${readFileSync(monitors, "utf8")} `)
  const moved = pluginStamps(dir, "b1")
  expect(moved.reload).toBe(s.reload)
  expect(moved.restart).not.toBe(s.restart)
})

// 印の引数の名前は、比べる側（stamp.go の定数）と、受けるコマンドの引数（clients_claude_code.go の kong の名前）と同じ
test("the stamp flag names match the Go side", () => {
  const stamp = readFileSync("clients/claude-code/program/stamp.go", "utf8")
  expect(stamp).toContain(`ReloadStampFlag  = "${RELOAD_FLAG}"`)
  expect(stamp).toContain(`RestartStampFlag = "${RESTART_FLAG}"`)
  const clients = readFileSync("cmd/matomezu/clients_claude_code.go", "utf8")
  expect(clients).toContain(`name:"${RELOAD_FLAG.slice(2)}"`)
  expect(clients).toContain(`name:"${RESTART_FLAG.slice(2)}"`)
})

test("the version of the Codex plugin follows its contents: it stays the same when nothing changed, so the hooks stay trusted", () => {
  const manifest = ".codex-plugin/plugin.json"
  const dir = mkdtempSync(join(tmpdir(), "codex-version-"))
  cpSync("clients/codex", dir, { recursive: true, filter: notGoPackage })
  const written = JSON.parse(readFileSync(join(dir, manifest), "utf8")).version as string
  const first = withContentVersion(dir, manifest)
  const version = JSON.parse(first).version as string
  expect(version).toMatch(/^\d+\.\d+\.\d+\+[0-9a-f]{12}$/)
  expect(version.startsWith(`${written}+`)).toBe(true)
  // 書いたあとの写しからも同じ（前の印は数えない）
  writeFileSync(join(dir, manifest), first)
  expect(withContentVersion(dir, manifest)).toBe(first)
  const hooks = readFileSync(join(dir, "hooks/hooks.json"), "utf8")
  writeFileSync(join(dir, "hooks/hooks.json"), `${hooks}\n`)
  expect(JSON.parse(withContentVersion(dir, manifest)).version).not.toBe(version)
})
