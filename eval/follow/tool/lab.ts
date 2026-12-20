// 追従を比べる道具の試し場: 1 回ごとに、保管庫フォルダ・作業のリポジトリ・Codex の家・PATH の包みを、リポジトリの外の新しいフォルダに作る。
// いつもの常駐・開発の常駐・利用者の Codex の家には書かない（Codex のログインの auth.json はリンクで共有する。写すと、トークンの更新で片方のログインが切れうる）
import { chmodSync, cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { startResident } from "../../drawing/tool/resident"
import type { Resident } from "../../drawing/tool/programs"

export const STATE = process.env.EVAL_FOLLOW_STATE ?? join(homedir(), ".local/state/matomezu-follow")
export const CACHE = join(STATE, ".cache")
const REPO = resolve(import.meta.dir, "../../..")

export interface Lab {
  dir: string
  work: string // AI の作業フォルダ（git のリポジトリ）
  bin: string // PATH の先頭に置く包み（matomezu）のフォルダ
  codexHome: string
  claudePlugin: string
  env: Record<string, string>
  resident: Resident
}

// command を流し、失敗なら投げる
export function must(cmd: string[], cwd: string, env?: Record<string, string>): string {
  const p = Bun.spawnSync(cmd, { cwd, env: env ?? process.env, stdout: "pipe", stderr: "pipe" })
  if (p.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${p.stderr.toString().slice(0, 500)}`)
  return p.stdout.toString()
}

// files は作業のリポジトリに初めから置くファイル（パス → 中身）
export async function makeLab(dir: string, binary: string, files: Record<string, string>, codexConfig: string): Promise<Lab> {
  const work = join(dir, "work")
  const bin = join(dir, "bin")
  const codexHome = join(dir, "codex-home")
  for (const d of [work, bin, codexHome, join(dir, ".cache")]) mkdirSync(d, { recursive: true })

  // PATH の matomezu の包み。Codex は MCP に PATH のほかをほぼ渡さないので、環境変数でなく包みで保管庫フォルダを決める
  const home = join(dir, ".home")
  writeFileSync(join(bin, "matomezu"), `#!/bin/sh\nexport MATOMEZU_HOME='${home}'\nexec '${binary}' "$@"\n`)
  chmodSync(join(bin, "matomezu"), 0o755)

  // プラグインは写しから入れる（リポジトリから入れると、開発の常駐へ切り替わる）
  const codexPlugin = join(dir, "plugins/codex")
  const claudePlugin = join(dir, "plugins/claude-code")
  cpSync(join(REPO, "clients/codex"), codexPlugin, { recursive: true })
  cpSync(join(REPO, "clients/claude-code"), claudePlugin, { recursive: true })

  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(work, path, ".."), { recursive: true })
    writeFileSync(join(work, path), text)
  }
  must(["git", "init", "-q", "-b", "main"], work)
  must(["git", "add", "-A"], work)
  must(["git", "-c", "user.name=lab", "-c", "user.email=lab@example.invalid", "commit", "-q", "-m", "Initial commit"], work)
  must(["git", "config", "user.name", "lab"], work)
  must(["git", "config", "user.email", "lab@example.invalid"], work)

  const env: Record<string, string> = {
    HOME: homedir(),
    USER: process.env.USER ?? "user",
    LOGNAME: process.env.USER ?? "user",
    SHELL: "/bin/bash",
    LANG: "C.UTF-8",
    TERM: "xterm-256color",
    PATH: `${bin}:${homedir()}/.local/bin:/usr/local/bin:/usr/bin:/bin`,
    CODEX_HOME: codexHome,
    // AI のシェルは .bashrc が PATH を並べ替え、本物の matomezu を呼びうるので、環境変数でも決めておく
    MATOMEZU_HOME: home,
  }
  symlinkSync(join(homedir(), ".codex/auth.json"), join(codexHome, "auth.json"))
  writeFileSync(
    join(codexHome, "config.toml"),
    `${codexConfig}\n[tui]\nscreen_reader_detection_done = true\n[projects."${work}"]\ntrust_level = "trusted"\n`,
  )
  must(["codex", "plugin", "marketplace", "add", codexPlugin], work, env)
  must(["codex", "plugin", "add", "matomezu@matomezu"], work, env)

  const resident = await startResident(dir, binary, undefined, join(dir, "resident.log"))
  return { dir, work, bin, codexHome, claudePlugin, env, resident }
}
