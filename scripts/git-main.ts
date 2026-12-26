// git を流す部品と、ロックを持って流す部品（withLock）と、main を進める部品（mainLock・ff）と、origin へ push する部品（pushRef）。テスター・merge-request.ts・integration.ts などが使う
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { join } from "node:path"

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
}

// リポジトリの共通の git の置き場（どの worktree から見ても同じ）
export const commonDir = (dir: string) => git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir")

export function gitOk(dir: string, ...args: string[]): boolean {
  return spawnSync("git", args, { cwd: dir, stdio: "ignore" }).status === 0
}

// a が b の祖先か
export const isAncestor = (dir: string, a: string, b: string) => gitOk(dir, "merge-base", "--is-ancestor", a, b)

export const short = (sha: string) => sha.slice(0, 8)

// dir のリポジトリの worktree のうち、main を checkout している物（git worktree list --porcelain から）
export function mainWorktree(dir: string): string | undefined {
  for (const block of git(dir, "worktree", "list", "--porcelain").split("\n\n")) {
    const lines = block.split("\n")
    if (lines.includes("branch refs/heads/main"))
      return lines.find(l => l.startsWith("worktree "))?.slice("worktree ".length)
  }
  return undefined
}

// main を進める所（ff・push・作り直し）を 1 本ずつにするロック。テストのロック（queueLock）とは別。
// restart-subs.ts も取り、作り直しの間にサブを出直させない
const mainLock = (common: string) => join(common, "merge-queue-main.lock")

// mainLock を持って fn を流す
export const withMainLock = <T>(common: string, fn: () => T | Promise<T>): Promise<T> => withLock(mainLock(common), fn)

// ロックのファイル lock を持って fn を流す。flock の子がこちらの標準入力が閉じるまで持つので、このプロセスが落ちてもロックは外れる
export async function withLock<T>(lock: string, fn: () => T | Promise<T>): Promise<T> {
  const holder = spawn("flock", [lock, "-c", "echo; cat"], { stdio: ["pipe", "pipe", "ignore"] })
  const exited = new Promise<void>(res => holder.once("close", () => res()))
  await new Promise<void>((res, rej) => {
    holder.stdout.once("data", () => res())
    holder.once("error", rej)
    holder.once("close", code => rej(new Error(`flock がロックを取れなかった（終了コード ${code}）`)))
  })
  try {
    return await fn()
  } finally {
    holder.stdin.end()
    await exited
  }
}

// 追跡するファイルの未コミット（無ければ空）
export const trackedChanges = (dir: string) => git(dir, "status", "--porcelain", "--untracked-files=no")

// main の worktree の、追跡するファイルに未コミットがあるか
export const isDirty = (main: string) => trackedChanges(main) !== ""

// main を checkout している worktree で main を tip まで進める。main が base から動いていれば moved、
// 追跡するファイルに未コミットがあれば dirty、ほかの理由で進められなければ failed
export function fastForward(main: string, base: string, tip: string): "done" | "moved" | "dirty" | "failed" {
  if (git(main, "rev-parse", "refs/heads/main") !== base) return "moved"
  if (isDirty(main)) return "dirty"
  if (gitOk(main, "merge", "-q", "--ff-only", tip)) return "done"
  return git(main, "rev-parse", "refs/heads/main") === base ? "failed" : "moved"
}

export type Pushed = { ok: true } | { ok: false; why: string }

// push を待つ上限（秒）。接続が切れると、OS が送り直しをあきらめるまで git は十数分戻らない
const PUSH_LIMIT_SEC = 120

// ref を origin へ push する（force はしない）。失敗したら理由の 1 行。limitSec で戻らなければ打ち切る。
// spawnSync の timeout は git だけを止めて ssh を残すので、プロセスのグループごと止める timeout コマンドで流す
export function pushRef(dir: string, ref: string, limitSec = PUSH_LIMIT_SEC): Pushed {
  const from = performance.now()
  const r = spawnSync("timeout", ["-k", "5", String(limitSec), "git", "push", "-q", "origin", ref], {
    cwd: dir,
    encoding: "utf8",
  })
  if (r.status === 0) return { ok: true }
  if (performance.now() - from >= limitSec * 1000)
    return { ok: false, why: `${limitSec} 秒待っても終わらず、打ち切った` }
  const why = r.stderr || r.stdout || r.error?.message || `終了コード ${r.status}`
  return { ok: false, why: why.trim().split("\n")[0] ?? "" }
}

// main を origin へ push する。失敗は次に main が進むときの push で追いつく
export const pushMain = (main: string): Pushed => pushRef(main, "main")
