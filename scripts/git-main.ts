// git を流す部品と、ロックを持って流す部品（withLock）と、main を進める部品（mainLock・ff・push）。テスター・merge-request.ts・integration.ts などが使う
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { join, resolve } from "node:path"

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

// リポジトリの共通の git の置き場（どの worktree から見ても同じ）
export const commonDir = (dir: string) => resolve(dir, git(dir, "rev-parse", "--git-common-dir"))

export function gitOk(dir: string, ...args: string[]): boolean {
  return spawnSync("git", args, { cwd: dir, stdio: "ignore" }).status === 0
}

export const short = (sha: string) => sha.slice(0, 8)

// main を進める所（ff・push・作り直し）を 1 本ずつにするロック。テストのロック（queueLock）とは別。
// restart-subs.ts も取り、作り直しの間にサブを出直させない
export const mainLock = (common: string) => join(common, "merge-queue-main.lock")

// mainLock を持って fn を流す
export const withMainLock = <T>(common: string, fn: () => T | Promise<T>): Promise<T> => withLock(mainLock(common), fn)

// ほかが持っていて、待たずに取れなかった印
export const busy = Symbol("busy")

// ロックのファイル lock を持って fn を流す。flock の子がこちらの標準入力が閉じるまで持つので、このプロセスが落ちてもロックは外れる。
// wait が false なら、ほかが持っているときに待たずに busy を返す
export function withLock<T>(lock: string, fn: () => T | Promise<T>): Promise<T>
export function withLock<T>(lock: string, fn: () => T | Promise<T>, o: { wait: false }): Promise<T | typeof busy>
export async function withLock<T>(
  lock: string,
  fn: () => T | Promise<T>,
  o: { wait: boolean } = { wait: true },
): Promise<T | typeof busy> {
  const holder = spawn("flock", [...(o.wait ? [] : ["-n"]), lock, "-c", "echo; cat"], {
    stdio: ["pipe", "pipe", "ignore"],
  })
  const exited = new Promise<void>(res => holder.once("close", () => res()))
  const got = await new Promise<boolean>((res, rej) => {
    holder.stdout.once("data", () => res(true))
    holder.once("error", rej)
    holder.once("close", code =>
      !o.wait && code === 1 ? res(false) : rej(new Error(`flock がロックを取れなかった（終了コード ${code}）`)),
    )
  })
  if (!got) return busy
  try {
    return await fn()
  } finally {
    holder.stdin.end()
    await exited
  }
}

// main を checkout している worktree で main を tip まで進める。main が base から動いていれば moved、
// 追跡するファイルに未コミットがあれば dirty、ほかの理由で進められなければ failed
export function fastForward(main: string, base: string, tip: string): "done" | "moved" | "dirty" | "failed" {
  if (git(main, "rev-parse", "refs/heads/main") !== base) return "moved"
  if (git(main, "status", "--porcelain", "--untracked-files=no") !== "") return "dirty"
  if (gitOk(main, "merge", "-q", "--ff-only", tip)) return "done"
  return git(main, "rev-parse", "refs/heads/main") === base ? "failed" : "moved"
}

export type Pushed = { ok: true } | { ok: false; why: string }

// main を origin へ push する。失敗したら理由の 1 行
export function pushMain(main: string): Pushed {
  const r = spawnSync("git", ["push", "-q", "origin", "main"], { cwd: main, encoding: "utf8" })
  if (r.status === 0) return { ok: true }
  return { ok: false, why: (r.stderr || r.stdout || `終了コード ${r.status}`).trim().split("\n")[0] ?? "" }
}
