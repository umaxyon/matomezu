// 取り込みの頼みの結果と、メモリの上限で AI か常駐が止まった知らせ（scripts/limit-hits.ts）と、AI の新しい版の見回りの知らせ（scripts/ai-updates.ts）の見張り。テスターが tester.ts と別に Claude Code のバックグラウンドで流し、書き出しの to（と host）へ text をそのまま send_message で送る（テスターの手順）。
//   bun scripts/merge-results.ts [--ack <id>...]   （main の worktree で）
//   --ack: 前の書き出しの結果のうち、送り終えた物の id。消してから見張る（送る前に止まった物は次の書き出しにまた出る）
// 送っていない結果があれば、その json（{ results: Message[] }）を標準出力に書いて終わる。無ければ出るまで待つ。
// 並んだ頼みがあるのに片付け役が動いていなければ、起こし直す。待つ間は WATCH_EVERY_MS ごとに見張りの印を書く（merge-request.ts が古いと知らせる）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { updatesWatch } from "./ai-updates"
import { commonDir, git, mainWorktree } from "./git-main"
import { limitWatch } from "./limit-hits"
import { queueDir } from "./merge-queue"
import { ackResults, queued, results, runnerRunning, startRunner } from "./request-store"

const WATCH_EVERY_MS = 5_000
// 見張りの印がこれより古ければ、見張りが回っていないと見る
const WATCH_STALE_MS = 2 * 60_000

const watchFile = (common: string) => join(queueDir(common), "results-watch")

export function beatWatch(common: string, now = new Date()): void {
  mkdirSync(queueDir(common), { recursive: true })
  writeFileSync(watchFile(common), now.toISOString())
}

// 見張りが回っていなければ、最後に見張った時刻（印が無ければ「無い」）。回っていれば undefined
export function watchStopped(common: string, now: Date): string | undefined {
  const f = watchFile(common)
  if (!existsSync(f)) return "無い"
  const at = readFileSync(f, "utf8").trim()
  return now.getTime() - Date.parse(at) > WATCH_STALE_MS ? at : undefined
}

export function parseAck(argv: string[]): string[] | string {
  if (argv.length === 0) return []
  if (argv[0] !== "--ack" || argv.length < 2) return "bun scripts/merge-results.ts [--ack <id>...]"
  return argv.slice(1)
}

async function watch(main: string, ack: string[]): Promise<void> {
  const common = commonDir(main)
  ackResults(common, ack)
  const watchLimits = limitWatch(common)
  for (;;) {
    beatWatch(common)
    // 上限の見張りが落ちても、取り込みの結果は届ける
    await watchLimits().catch(e => console.error(`メモリの上限の見張りが落ちた: ${e instanceof Error ? e.message : e}`))
    // 上限の見張りと GitHub の両方を待つと、印が古くなりうる
    beatWatch(common)
    await updatesWatch(common, main).catch(e =>
      console.error(`AI の更新の見張りが落ちた: ${e instanceof Error ? e.message : e}`),
    )
    const found = results(common)
    if (found.length > 0) {
      console.log(JSON.stringify({ results: found }, null, 2))
      return
    }
    if (queued(common).length > 0 && !runnerRunning(common)) await startRunner(main)
    await Bun.sleep(WATCH_EVERY_MS)
  }
}

if (import.meta.main) {
  const ack = parseAck(process.argv.slice(2))
  if (typeof ack === "string") {
    console.error(ack)
    process.exit(2)
  }
  const main = mainWorktree(git(process.cwd(), "rev-parse", "--show-toplevel"))
  if (!main) {
    console.error("main を checkout している worktree が無い")
    process.exit(2)
  }
  await watch(main, ack)
}
