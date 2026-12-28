// この回の試しのフォルダ: 会話のフォルダ・試しの常駐の保管庫フォルダ・PATH の matomezu の包みを、リポジトリの外に作る
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { Place } from "../programs/program"

export const STATE = process.env.EVAL_ENVIRONMENTS_STATE ?? join(homedir(), ".local/state/matomezu-env")
const REPO = resolve(import.meta.dir, "../../..")

export function makePlace(key: string, binary: string): Place {
  const dir = join(STATE, "runs", key)
  const place: Place = { dir, work: join(dir, "work"), bin: join(dir, "bin"), home: join(dir, ".home"), repo: REPO }
  for (const d of [place.work, place.bin, join(dir, ".cache")]) mkdirSync(d, { recursive: true })
  writeFileSync(join(place.bin, "matomezu"), `#!/bin/sh\nexport MATOMEZU_HOME='${place.home}'\nexec '${binary}' "$@"\n`)
  chmodSync(join(place.bin, "matomezu"), 0o755)
  return place
}

// 環境変数に試しのフォルダを持つプロセス（この回に起動した物とその子だけ）を止める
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
