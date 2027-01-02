// この回の試しのフォルダ: 会話のフォルダ・試しの常駐の保管庫フォルダ・PATH の matomezu の包みを、リポジトリの外に作る
import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { Place } from "../programs/program"

export const STATE = process.env.EVAL_ENVIRONMENTS_STATE ?? join(homedir(), ".local/state/matomezu-env")
const REPO = resolve(import.meta.dir, "../../..")

// PATH の先頭に置く、exe を起動する入口。Windows は、npm で入れたときと同じに、.cmd と、Git Bash が読む sh の 2 つを置く
export function entrance(bin: string, name: string, exe: string, env: Record<string, string> = {}): void {
  const sh = Object.entries(env).map(([k, v]) => `export ${k}='${v}'\n`)
  writeFileSync(join(bin, name), `#!/bin/sh\n${sh.join("")}exec '${exe.replaceAll("\\", "/")}' "$@"\n`, { mode: 0o755 })
  if (process.platform !== "win32") return
  const cmd = Object.entries(env).map(([k, v]) => `set "${k}=${v}"\r\n`)
  writeFileSync(join(bin, `${name}.cmd`), `@echo off\r\nsetlocal\r\n${cmd.join("")}"${exe}" %*\r\n`)
}

export function makePlace(key: string, binary: string): Place {
  mkdirSync(join(STATE, "runs"), { recursive: true })
  // Windows の短い名前（RUNNER~1 など）のままだと、中を指すかの比べが外れる
  const dir = join(realpathSync.native(join(STATE, "runs")), key)
  // matomezu run はホームの下にソケットを置く。その名前は、Linux で 107 字、ほかで 103 字まで
  if (join(dir, "user/.matomezu/run/1234567.sock").length > (process.platform === "linux" ? 107 : 103)) throw new Error(`試しの場所が長すぎる。EVAL_ENVIRONMENTS_STATE に短い場所を渡す: ${dir}`)
  const place: Place = { dir, work: join(dir, "work"), bin: join(dir, "bin"), home: join(dir, ".home"), repo: REPO }
  for (const d of [place.work, place.bin, join(dir, ".cache")]) mkdirSync(d, { recursive: true })
  // Windows の Muse Code は、フックと MCP に USERPROFILE を渡さない。無いと matomezu は、ふだんのホームを使う
  const user = process.platform === "win32" ? { USERPROFILE: join(dir, "user") } : undefined
  entrance(place.bin, "matomezu", binary, { MATOMEZU_HOME: place.home, ...user })
  return place
}

// この OS の、結果の名前（updates/targets.ts の id の末尾）
export const OS = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "linux"

// 題に書く、この OS の呼び名
export const WHERE = { linux: "WSL", windows: "Windows", mac: "Mac" }[OS]

// Linux: 環境変数に試しのフォルダを持つプロセス（この回に起動した物とその子だけ）を止める
export async function stopAll(place: Place): Promise<void> {
  const mine = () =>
    readdirSync("/proc")
      .filter(p => /^\d+$/.test(p) && Number(p) !== process.pid)
      .filter(p => {
        try {
          return readFileSync(`/proc/${p}/environ`, "utf8").includes(`MATOMEZU_HOME=${place.home}\0`)
        } catch {
          return false
        }
      })
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    for (const pid of mine()) {
      try {
        process.kill(Number(pid), signal)
      } catch {
        // もう終わっている
      }
    }
    for (let i = 0; i < 50 && mine().length > 0; i++) await Bun.sleep(100)
  }
}
