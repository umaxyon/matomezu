// 平行作業の worktree のブランチを main へ入れ（テストの読まない md の直しだけなら並ばずに、ほかは取り込みのキューに並べて）、結果を返す。サブは Claude Code のバックグラウンドで流す
//   bun scripts/merge-request.ts
// 進め方
//   1. この worktree のブランチの先（頼んだ時の sha）を決め、並べられるかを確かめる（refusal）
//   2. main からの差分がテストの結果を変えない物（UNREAD_BY_TESTS の中身の直し）だけなら、並ばずに main を ff して push し、
//      HISTORY に 1 行を足して終わる（direct）。キューに並んでいる候補と衝突するなら、入れずに 3 へ進む
//   3. 並んでいる印（requestsDir の下の <pid>.json）を置く。restart-subs は印のある worktree のサブを起動し直さない
//   4. main の worktree の scripts/merge-queue.ts を --push で流す。このスクリプトの子にせず切り離す（spawnDetached）ので、
//      待つ間にこれが止められても、キューは終わりまで流れ、履歴（merge-queue.ts の HISTORY）に残り、印もキューが終わるまで残る。
//      キューのロックで 1 本ずつ並ぶ。前の回がロックを取った時に並んでいれば、その回に一緒に重ねて流され、結果はその回が書く
//   5. キューの結果を出し、外されたら次にする事を添える。印を消す。
//      入った物（2 でも 4 でも）が指摘改善事例を変えていたら、main_manager に知らせるよう添える
// 入れば 0、外されれば 1、並べなければ 2 で終わる
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inSlice } from "./mem-cap"
import {
  type Candidate,
  commonDir,
  fastForward,
  git,
  HISTORY,
  historyLine,
  type Outcome,
  pushMain,
  queueDir,
  queuedRequests,
  queueRunning,
  type Report,
  type Request,
  requestsDir,
  succeeded,
  unreadByTestsBetween,
  withMainLock,
} from "./merge-queue"

export type Situation = {
  branch: string | undefined
  changes: string
  hasMain: boolean
  inMain: boolean
  sha: string
  queued: Request[]
}

// 並べない理由。並べるなら undefined
export function refusal(s: Situation): string | undefined {
  if (!s.branch) return "ブランチを checkout していない"
  if (s.branch === "main") return "main 自身は並べない"
  if (s.changes) return `未コミットの変更がある:\n${s.changes}`
  if (s.inMain) return "この sha は main に入っている"
  if (!s.hasMain) return "main の最新を取り込んでいない"
  const same = s.queued.find(r => r.sha === s.sha)
  if (same) return `同じ sha が並んでいる（${same.worktree}）`
  return undefined
}

// 外された物に添える次の事
export function nextStep(o: Outcome): string | undefined {
  if (o.kind === "failed")
    return `次: main ${o.base.slice(0, 8)} を取り込み、落ちたテストを流して原因を調べ、直して並び直す（流し直しで通った物も、揺れの原因を直す）。組み合わせで迷えば、相手のブランチのサブか main_manager に相談する`
  if (o.kind === "conflict") return "次: main を取り込んで衝突を解き、並び直す"
  if (o.kind === "main-side") return "次: main の側の都合なので、main_manager に知らせる"
  return undefined
}

export type Direct =
  | { kind: "direct"; pushed: { ok: true } | { ok: false; why: string } }
  | { kind: "yield"; to: Request }
  | { kind: "moved" | "dirty" | "failed" }

// c を r の候補と重ねると衝突するか（キューは r を、c の入った main の上に重ねる）。試せなかったときも衝突とみなす
const conflictsWith = (main: string, c: Candidate, r: Request) =>
  spawnSync("git", ["merge-tree", "--write-tree", c.sha, r.sha], { cwd: main, stdio: "ignore" }).status !== 0

// テストの結果を変えない物だけのブランチを、キューに並ばずに main へ入れる。base は差分を確かめた時の main。
// main を進める所はキューと同じロック（mainLock）で 1 本ずつにし、入れば push して HISTORY に 1 行を足す。
// キューに並んでいる候補と衝突するなら、テストを流し終えた候補を外させないよう、入れずに yield を返す（キューに並ぶ）
export async function enterDirect(
  main: string,
  c: Candidate,
  base: string,
  queued: (common: string) => Request[] = queuedRequests,
): Promise<Direct> {
  const common = commonDir(main)
  const r: Direct = await withMainLock(common, () => {
    const to = queued(common).find(q => conflictsWith(main, c, q))
    if (to) return { kind: "yield" as const, to }
    const ff = fastForward(main, base, c.sha)
    return ff === "done" ? { kind: "direct" as const, pushed: pushMain(main) } : { kind: ff }
  })
  if (r.kind === "direct") {
    mkdirSync(queueDir(common), { recursive: true })
    appendFileSync(join(queueDir(common), HISTORY), `${historyLine({ ...c, kind: "direct" }, new Date())}\n`)
  }
  return r
}

// enterDirect で入れられなかったときの 1 行と次の事
export const DIRECT_REFUSED = {
  moved: "入れられなかった: 確かめた間に main が進んだ\n次: main を取り込み、並び直す",
  dirty:
    "入れられなかった: main の worktree の追跡するファイルに未コミットがある\n次: main の側の都合なので、main_manager に知らせる",
  failed: "入れられなかった: main を fast-forward できなかった\n次: main の側の都合なので、main_manager に知らせる",
}

// 指摘改善事例のファイル。増えたら main_manager が判断の基準を直す（AGENT.md「指摘改善事例」）
export const CASES = ".claude/shiteki-kaizen.md"

// main に入れた物が事例を変えていたときに添える次の事
export const casesStep = (changed: string[]) =>
  changed.includes(CASES)
    ? "次: 指摘改善事例が main に入ったので、main_manager に send_message で知らせる（判断の基準を直すため）"
    : undefined

// cmd を、このプロセスの子にせずに起こし、その pid を返す。出力は log に書く。
// Claude Code は止めたタスクのプロセスを親子の筋（ppid）で辿って止めるので、子なら detached でも一緒に止められる。
// すぐ終わる sh を挟み、その sh が起こした孫にする（親の sh が終われば、孫は辿られない）
export async function spawnDetached(cmd: string, args: string[], cwd: string, log: string): Promise<number> {
  const sh = spawn("sh", ["-c", '"$@" >"$LOG" 2>&1 </dev/null & echo $!', "sh", cmd, ...args], {
    cwd,
    detached: true,
    env: { ...process.env, LOG: log },
    stdio: ["ignore", "pipe", "inherit"],
  })
  let out = ""
  sh.stdout.on("data", d => {
    out += d
  })
  const code = await new Promise<number>(res => sh.on("close", c => res(c ?? 1)))
  const pid = Number(out.trim())
  if (code !== 0 || !Number.isInteger(pid) || pid <= 0) throw new Error(`${cmd} を起こせなかった（${out.trim()}）`)
  return pid
}

function mainWorktree(dir: string): string | undefined {
  const blocks = git(dir, "worktree", "list", "--porcelain").split("\n\n")
  const main = blocks.find(b => b.split("\n").includes("branch refs/heads/main"))
  return main?.split("\n")[0]?.replace(/^worktree /, "")
}

const ok = (dir: string, ...args: string[]) => {
  try {
    git(dir, ...args)
    return true
  } catch {
    return false
  }
}

async function request(): Promise<number> {
  const dir = git(process.cwd(), "rev-parse", "--show-toplevel")
  const common = commonDir(dir)
  const main = mainWorktree(dir)
  if (!main) {
    console.error("main を checkout している worktree が無い")
    return 2
  }
  const sha = git(dir, "rev-parse", "HEAD")
  // main の先は 1 回だけ読み、並べるかの確かめと、並ばずに入れるときの差分と ff に同じ物を使う
  const base = git(dir, "rev-parse", "refs/heads/main")
  const branch = ok(dir, "symbolic-ref", "-q", "HEAD") ? git(dir, "symbolic-ref", "--short", "HEAD") : undefined
  const why = refusal({
    branch,
    // git() は前後の空白を落とし、はじめの行の印の列がずれるので、末尾だけ落とす
    changes: execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd: dir,
      encoding: "utf8",
    }).trimEnd(),
    hasMain: ok(dir, "merge-base", "--is-ancestor", base, sha),
    inMain: ok(dir, "merge-base", "--is-ancestor", sha, base),
    sha,
    queued: queuedRequests(common),
  })
  if (why || !branch) {
    console.error(`並べない: ${why}`)
    return 2
  }

  const cases = casesStep(git(dir, "diff", "--name-only", base, sha).split("\n"))
  if (unreadByTestsBetween(dir, base, sha)) {
    const r = await enterDirect(main, { name: branch, sha }, base)
    if (r.kind === "yield")
      console.log(
        `キューに並んでいる ${r.to.branch} ${r.to.sha.slice(0, 8)} と衝突するので、テストを流さずには入れず、並ぶ`,
      )
    else if (r.kind !== "direct") {
      console.log(DIRECT_REFUSED[r.kind])
      return 1
    } else {
      console.log(`テストを流さずに入った: ${branch} ${sha.slice(0, 8)}`)
      if (cases) console.log(cases)
      if (r.pushed.ok) {
        console.log("push 済み")
        return 0
      }
      console.log(`push に失敗（${r.pushed.why}）\n次: main に入ったが push に失敗したので、main_manager に知らせる`)
      return 1
    }
  }

  mkdirSync(requestsDir(common), { recursive: true })
  const mark = join(requestsDir(common), `${process.pid}.json`)
  const result = join(requestsDir(common), `${process.pid}.result`)
  const out = join(requestsDir(common), `${process.pid}.log`)
  const me: Request = { branch, sha, worktree: dir, pid: process.pid, at: new Date().toISOString() }
  // pid が使い回されていれば、止められた前の頼みの結果が残っている。一緒に流された物と取り違えないよう、並ぶ前に消す
  rmSync(result, { force: true })
  writeFileSync(mark, JSON.stringify(me))
  try {
    console.log(`並んだ: ${branch} ${sha.slice(0, 8)}`)
    // キューは、頼んだセッションの枠でなく、テストの枠で流す（scripts/mem-cap.ts）
    const [bin = "", ...args] = inSlice(
      [
        process.execPath,
        join(main, "scripts", "merge-queue.ts"),
        "--main",
        main,
        "--push",
        "--result",
        result,
        `${branch}:${sha}`,
      ],
      "tests",
    )
    const queuePid = await spawnDetached(bin, args, main, out)
    const queued = { ...me, queuePid }
    writeFileSync(mark, JSON.stringify(queued))
    while (queueRunning(common, queued)) await Bun.sleep(1000)
    console.log(readFileSync(out, "utf8").trimEnd())
    if (!existsSync(result)) {
      console.log(`キューが結果を書かずに終わった（ログ ${out}）。main_manager に知らせる`)
      return 1
    }
    const report = JSON.parse(readFileSync(result, "utf8")) as Report
    for (const o of report.outcomes) {
      const next = nextStep(o)
      if (next) console.log(next)
    }
    if (cases && report.outcomes.some(o => o.kind === "merged")) console.log(cases)
    if (report.pushed && !report.pushed.ok)
      console.log("次: main に入ったが push に失敗したので、main_manager に知らせる")
    rmSync(out, { force: true })
    return succeeded(report) ? 0 : 1
  } finally {
    rmSync(mark, { force: true })
    rmSync(result, { force: true })
  }
}

if (import.meta.main) process.exit(await request())
