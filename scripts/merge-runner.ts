// 並んだ取り込みの頼み（request-store.ts）を 1 件ずつ（落ちたテストの直しを先に、ほかは古い順）integration へ入れ、結果を書く片付け役。
// merge-request.ts が、動いていなければ起こす（request-store.ts の startRunner）。頼んだ会話を止めても残るよう、sh を挟んだ孫にし、テストの枠の自分のスコープで動かす。
//   bun scripts/merge-runner.ts   （main の worktree で。main のコードで動き、頼んだ worktree は使わない）
// runnerLock を持つ間だけ動き、頼みが無くなれば終わる。
// 入れる途中で止まった頼み（started の付いた物）は入れ直さず、integration に入っていれば integrated、無ければ interrupted の結果にする
import { commonDir, git, isAncestor, mainWorktree, short, withLock } from "./git-main"
import { INTEGRATION_REF, refOf, requestInMain } from "./integration"
import { integrate } from "./merge-request"
import {
  markStarted,
  type Queued,
  queued,
  type Result,
  type ResultKind,
  removeQueued,
  runnerLock,
  writeResult,
} from "./request-store"
import { fixOfRed } from "./tester-state"

function resultOf(r: Queued, kind: ResultKind, lines: string[], now = new Date()): Result {
  const head = `取り込みの頼み（${r.addressee.ticket}${r.addressee.done ? " done" : ""}、${r.branch} ${short(r.sha)}）の結果:`
  return {
    id: r.id,
    at: now.toISOString(),
    branch: r.branch,
    sha: r.sha,
    to: r.addressee.workroom,
    ...(r.addressee.host ? { host: r.addressee.host } : {}),
    ticket: r.addressee.ticket,
    ...(r.addressee.done ? { done: true as const } : {}),
    kind,
    text: [head, ...lines].join("\n"),
  }
}

type Integrate = typeof integrate

// 頼み 1 つを入れて結果を書き、頼みを消す。dir は git を流す worktree（main の worktree）
export async function runOne(dir: string, main: string, r: Queued, put: Integrate = integrate): Promise<Result> {
  const common = commonDir(dir)
  const result = await (async (): Promise<Result> => {
    if (r.started) {
      if (isAncestor(dir, r.sha, refOf(dir, INTEGRATION_REF) ?? ""))
        return resultOf(r, "integrated", [
          `integration に入った: ${r.branch} ${short(r.sha)}`,
          ...(requestInMain(dir, "refs/heads/main", r.sha) ? ["main に入った"] : []),
        ])
      return resultOf(r, "interrupted", ["入れる途中で片付け役が止まり、integration に入っていない", "次: 流し直す"])
    }
    markStarted(common, r)
    try {
      const done = await put(dir, main, r.branch, r.sha, r.addressee)
      return resultOf(r, done.kind, done.lines)
    } catch (e) {
      return resultOf(r, "error", [
        `入れる途中で誤りが出た: ${e instanceof Error ? e.message : String(e)}`,
        "次: main_manager に知らせる",
      ])
    }
  })()
  writeResult(common, result)
  removeQueued(common, r.id)
  return result
}

// 頼みが無くなるまで入れる。落ちたテストの直しを先に、ほかは古い順（1 件ごとに見直す）
export async function drain(dir: string, main: string, put: Integrate = integrate): Promise<void> {
  const common = commonDir(dir)
  await withLock(runnerLock(common), async () => {
    const next = () => queued(common, fixOfRed(dir))[0]
    for (let r = next(); r; r = next()) {
      const result = await runOne(dir, main, r, put)
      console.log(`${new Date().toISOString()} ${result.kind} ${r.branch} ${short(r.sha)}`)
    }
  })
}

if (import.meta.main) {
  const dir = git(process.cwd(), "rev-parse", "--show-toplevel")
  const main = mainWorktree(dir)
  if (!main) {
    console.error("main を checkout している worktree が無い")
    process.exit(2)
  }
  await drain(main, main)
}
