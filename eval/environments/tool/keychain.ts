// Mac で、ホームを替えると鍵の入れ物（キーチェーン）が無く、アプリが「見つかりません」の窓を出して待つ。試しのホームの中に空の物を作って開けておく
import { mkdirSync } from "node:fs"
import { join } from "node:path"

export function makeKeychain(env: Record<string, string>): void {
  const home = env.HOME as string
  for (const d of ["Library/Keychains", "Library/Preferences"]) mkdirSync(join(home, d), { recursive: true })
  const at = join(home, "Library/Keychains/eval.keychain-db")
  const password = "eval-only"
  for (const args of [
    ["create-keychain", "-p", password, at],
    ["list-keychains", "-d", "user", "-s", at],
    ["default-keychain", "-d", "user", "-s", at],
    ["set-keychain-settings", at],
    ["unlock-keychain", "-p", password, at],
  ]) {
    const r = Bun.spawnSync(["/usr/bin/security", ...args], { env, stdout: "ignore", stderr: "pipe" })
    if (r.exitCode !== 0) throw new Error(`security ${args[0]}: ${r.stderr}`)
  }
}
