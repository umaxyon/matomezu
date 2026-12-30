// 取り込みの頼みと、その結果の置き場。merge-request.ts が頼みを並べ、merge-runner.ts が queued の順に入れて結果を書き、
// merge-results.ts が結果を書き出してテスターが頼んだワークルームへ送る（テスターの手順）。
//   <共通 dir>/merge-queue/requests/q-<id>.json  並んでいる頼み（入れ始めたら started）
//   <共通 dir>/merge-queue/results/<id>.json     入れた・断った結果（送り終えたと知らされたら消す）
// 頼みのファイルは q- で始まる（ほかの名前のファイルは頼みと読まない）
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { envPerFolder } from "./bun-env"
import { commonDir } from "./git-main"
import type { Addressee } from "./integration"
import { inSlice } from "./mem-cap"
import { queueDir } from "./merge-queue"

export type Queued = {
  id: string
  branch: string
  sha: string
  // 頼んだ worktree（見せるだけ。入れるときは使わない）
  worktree: string
  at: string
  addressee: Addressee
  // 入れ始めた時刻。これのある頼みが残っていれば、入れる途中で片付け役が止まった
  started?: string
}

// integrated: integration に入った。conflict: 衝突した・作り直せなかった。failed: 確かめで落ちた。
// refused: 頼めない（用語集を変えた）。moving: integration が動き続けた。interrupted: 入れる途中で片付け役が止まった。error: 片付け役の中の例外
export type ResultKind = "integrated" | "conflict" | "failed" | "refused" | "moving" | "interrupted" | "error"

// 見張り（scripts/merge-results.ts）が書き出し、テスターが to へ text をそのまま送る文
export type Message = {
  id: string
  at: string
  // 送る先のワークルームとホスト（ほかのホストへ送るときだけ）
  to: string
  host?: string
  text: string
}

// 取り込みの頼みの結果
export type Result = Message & {
  branch: string
  sha: string
  ticket: string
  done?: true
  kind: ResultKind
}

// 宛先の無い落ち（チケットの無い頼み・頼みでないコミット）と、上限で止まった知らせを送る先
export const MANAGER = "main_manager"
// 見張りと tester.ts を回すワークルーム
export const TESTER = "qa1_haiku"

export const requestsDir = (common: string) => join(queueDir(common), "requests")
export const resultsDir = (common: string) => join(queueDir(common), "results")
const QUEUED = /^q-.+\.json$/

const fileOf = (common: string, id: string) => join(requestsDir(common), `q-${id}.json`)

// 書きかけを読まれないように、別の名前で書いてから置き換える
export function writeAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(value))
  renameSync(tmp, path)
}

// 並んでいる頼み。入れ始めた物、先に入れる物（isFix。落ちたテストの直し）、ほかの順で、それぞれ古い順。読めない物は消す
export function queued(common: string, isFix: (r: Queued) => boolean = () => false): Queued[] {
  const rank = (r: Queued) => (r.started ? 0 : isFix(r) ? 1 : 2)
  const dir = requestsDir(common)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(f => QUEUED.test(f))
    .flatMap(f => {
      const path = join(dir, f)
      try {
        return [JSON.parse(readFileSync(path, "utf8")) as Queued]
      } catch {
        rmSync(path, { force: true })
        return []
      }
    })
    .sort((a, b) => rank(a) - rank(b) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
}

// 頼みを並べた答え。ahead は前に並んでいる数（入れている物も数える）
export type Placed =
  | { kind: "queued"; ahead: number }
  | { kind: "same"; ahead: number }
  | { kind: "replaced"; ahead: number; old: string }

// isAncestor(a, b) は a が b の祖先か。isFix は queued の物
export function place(
  common: string,
  r: Queued,
  isAncestor: (a: string, b: string) => boolean,
  isFix?: (r: Queued) => boolean,
): Placed {
  const all = queued(common, isFix)
  const ahead = (id: string) => all.findIndex(q => q.id === id)
  const same = all.find(q => q.sha === r.sha)
  if (same) return { kind: "same", ahead: ahead(same.id) }
  // まだ入れ始めていない、同じブランチ・チケット・done の古い頼みで、新しい sha がその子孫なら置き換える（後の頼みに先の変更も入る）
  const old = all.find(
    q =>
      !q.started &&
      q.branch === r.branch &&
      q.addressee.ticket === r.addressee.ticket &&
      q.addressee.done === r.addressee.done &&
      q.addressee.workroom === r.addressee.workroom &&
      q.addressee.host === r.addressee.host &&
      isAncestor(q.sha, r.sha),
  )
  if (old) {
    writeAtomic(fileOf(common, old.id), { ...r, id: old.id, at: old.at })
    return { kind: "replaced", ahead: ahead(old.id), old: old.sha }
  }
  writeAtomic(fileOf(common, r.id), r)
  return { kind: "queued", ahead: queued(common, isFix).findIndex(q => q.id === r.id) }
}

export function markStarted(common: string, r: Queued, now = new Date()): Queued {
  const started = { ...r, started: now.toISOString() }
  writeAtomic(fileOf(common, r.id), started)
  return started
}

export function removeQueued(common: string, id: string): void {
  rmSync(fileOf(common, id), { force: true })
}

export function writeResult<T extends Message>(common: string, r: T): void {
  writeAtomic(join(resultsDir(common), `${r.id}.json`), r)
}

// 送っていない文（古い順）
export function results(common: string): Message[] {
  const dir = resultsDir(common)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(f => f.endsWith(".json"))
    .flatMap(f => {
      try {
        return [JSON.parse(readFileSync(join(dir, f), "utf8")) as Message]
      } catch {
        return []
      }
    })
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))
}

// 送り終えた文を消す
export function ackResults(common: string, ids: string[]): void {
  for (const id of ids) rmSync(join(resultsDir(common), `${id}.json`), { force: true })
}

// 頼みの id。時刻の順に並び、同じ時刻でも sha で分かれる
export const requestId = (now: Date, sha: string) => `${now.getTime()}-${sha.slice(0, 8)}`

// ---- 片付け役（merge-runner.ts） ----

export const runnerLock = (common: string) => join(common, "merge-runner.lock")

// 片付け役が動いているか（runnerLock を誰かが持っているか）
export function runnerRunning(common: string): boolean {
  return spawnSync("flock", ["-n", runnerLock(common), "true"]).status !== 0
}

const RUNNER = "scripts/merge-runner.ts"
const runnerLog = (common: string) => join(queueDir(common), "runner.log")

// 片付け役を起こす。sh を挟んで孫にし（Claude Code などは、会話のタスクを止めるとき親子の筋を辿って消す）、
// テストの枠の自分のスコープで動かす（頼んだ会話のセッションの枠のスコープが閉じても残る）。
// main の worktree のコードで動かし、main の worktree に RUNNER が無ければ from の worktree の物で動かす
export async function startRunner(main: string, from = main): Promise<void> {
  const common = commonDir(main)
  mkdirSync(queueDir(common), { recursive: true })
  const cwd = existsSync(join(main, RUNNER)) ? main : from
  const [cmd = "bun", ...args] = inSlice(["bun", RUNNER], "tests")
  const sh = spawn("sh", ["-c", '"$@" >>"$LOG" 2>&1 </dev/null & echo $!', "sh", cmd, ...args], {
    cwd,
    detached: true,
    env: { ...envPerFolder(), LOG: runnerLog(common) },
    stdio: ["ignore", "pipe", "inherit"],
  })
  let out = ""
  sh.stdout.on("data", d => {
    out += d
  })
  const code = await new Promise<number>(res => sh.on("close", c => res(c ?? 1)))
  if (code !== 0 || !(Number(out.trim()) > 0)) throw new Error(`片付け役を起こせなかった（${out.trim()}）`)
}
