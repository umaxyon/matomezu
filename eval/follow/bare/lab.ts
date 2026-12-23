// まっさらな環境の試し場: 利用者のホームの外に、作業フォルダ・保管庫フォルダと、AI ごとの Codex の家を作る。
// ホームの中に置くと、AI のプログラムが親のフォルダの利用者の指示（~/.claude/CLAUDE.md）を拾う
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { Resident } from "../../drawing/tool/programs"
import { startResident } from "../../drawing/tool/resident"
import { type Lab, must } from "../tool/lab"

export const STATE = process.env.EVAL_BARE_STATE ?? "/var/tmp/trial"
const REPO = resolve(import.meta.dir, "../../..")

// Codex のアカウントに付いてくるプラグイン（利用者の Google Drive や公開のページに書き出す物がある）。機能の切り替えでは消えないので、名指して切る
const ACCOUNT_PLUGINS = [
  "audiogen", "gmail", "google-calendar", "google-contacts", "google-drive", "openai-templates", "pages",
  "plugin-management", "sites", "video-tool", "visualize", "work-pets",
]
const NO_ACCOUNT = [
  "[features]", "apps = false", "remote_plugin = false",
  ...ACCOUNT_PLUGINS.map(n => `[plugins."${n}@openai-curated-remote"]\nenabled = false`),
].join("\n")

export interface BareLab {
  dir: string
  work: string
  resident: Resident
  seat(room: string, codexConfig: string, claude: boolean): Lab // AI 1 人分（同じ作業フォルダ・同じ常駐、Codex の家は別）
}

export async function makeBareLab(
  dir: string,
  binary: string,
  repo: { name: string; files: Record<string, string>; git: boolean },
  screen?: string,
): Promise<BareLab> {
  const work = join(dir, repo.name)
  const bin = join(dir, "bin")
  const home = join(dir, ".home")
  for (const d of [work, bin, join(dir, ".cache")]) mkdirSync(d, { recursive: true })
  // PATH の matomezu の包み（Codex は MCP に PATH のほかをほぼ渡さない）
  writeFileSync(join(bin, "matomezu"), `#!/bin/sh\nexport MATOMEZU_HOME='${home}'\nexec '${binary}' "$@"\n`)
  chmodSync(join(bin, "matomezu"), 0o755)
  const claudePlugin = join(dir, "plugins/claude-code")
  const codexPlugin = join(dir, "plugins/codex")
  cpSync(join(REPO, "clients/claude-code"), claudePlugin, { recursive: true })
  cpSync(join(REPO, "clients/codex"), codexPlugin, { recursive: true })
  const gitConfig = join(dir, "gitconfig")
  writeFileSync(gitConfig, "[user]\n\tname = lab\n\temail = lab@example.invalid\n[init]\n\tdefaultBranch = main\n")

  const base: Record<string, string> = {
    USER: process.env.USER ?? "user",
    LOGNAME: process.env.USER ?? "user",
    SHELL: "/bin/bash",
    LANG: "C.UTF-8",
    TERM: "xterm-256color",
    PATH: `${bin}:${homedir()}/.local/bin:/usr/local/bin:/usr/bin:/bin`,
    MATOMEZU_HOME: home,
    GIT_CONFIG_GLOBAL: gitConfig,
    // 利用者の claude.ai のコネクタ（Notion・Google Drive など）を読まない
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    // 利用者のアカウントに書き出す道具を渡さない
    CLAUDE_CODE_DISABLE_ARTIFACT: "1",
  }
  for (const [path, text] of Object.entries(repo.files)) {
    mkdirSync(join(work, path, ".."), { recursive: true })
    writeFileSync(join(work, path), text)
  }
  if (repo.git) {
    const env = { ...base, HOME: dir }
    must(["git", "init", "-q", "-b", "main"], work, env)
    must(["git", "add", "-A"], work, env)
    must(["git", "commit", "-q", "-m", "Initial commit"], work, env)
  }
  const resident = await startResident(dir, binary, screen, join(dir, "resident.log"))

  return {
    dir,
    work,
    resident,
    seat(room, codexConfig, claude) {
      const codexHome = join(dir, `codex-${room}`)
      if (codexConfig === "") {
        const HOME = join(dir, "claude-home")
        if (claude && !existsSync(HOME)) {
          mkdirSync(join(HOME, ".claude"), { recursive: true, mode: 0o700 })
          cpSync(join(homedir(), ".claude/.credentials.json"), join(HOME, ".claude/.credentials.json"))
          writeFileSync(join(HOME, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, theme: "dark" }))
        }
        return { dir, work, bin, codexHome, claudePlugin, env: { ...base, HOME }, resident }
      }
      // Codex はホームも空のフォルダにする（~/.agents/skills に利用者のスキルがあるため）
      const emptyHome = join(dir, `home-${room}`)
      mkdirSync(codexHome, { recursive: true })
      mkdirSync(emptyHome, { recursive: true })
      const env = { ...base, HOME: emptyHome, CODEX_HOME: codexHome }
      cpSync(join(homedir(), ".codex/auth.json"), join(codexHome, "auth.json"))
      writeFileSync(
        join(codexHome, "config.toml"),
        `${codexConfig}\n${NO_ACCOUNT}\n[tui]\nscreen_reader_detection_done = true\n[projects."${work}"]\ntrust_level = "trusted"\n`,
      )
      must(["codex", "plugin", "marketplace", "add", codexPlugin], work, env)
      must(["codex", "plugin", "add", "matomezu@matomezu"], work, env)
      return { dir, work, bin, codexHome, claudePlugin, env, resident }
    },
  }
}

// 専用ホームに複製したログイン情報だけを片付ける。試験記録は残す。
export function clearLoginCopies(dir: string, rooms: string[]) {
  for (const file of [
    "claude-home/.claude/.credentials.json",
    ...rooms.map(room => "codex-" + room + "/auth.json"),
    "agy-home/.config/antigravity/credential-user-scope",
    "agy-home/.gemini/antigravity-cli/antigravity-oauth-token-unified",
    "agy-home/.gemini/antigravity-cli/antigravity-oauth-token",
    "agy-home/.gemini/jetski-standalone-oauth-token-unified",
  ]) rmSync(join(dir, file), { force: true })
}
