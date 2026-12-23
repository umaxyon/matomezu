// 重いテスト（全部の e2e・go test ./...）を、テスターのテストのロック（merge-queue.lock）を取ってから流す。
// テスターが流している間は終わるまで待ち、流している間はテスターを待たせる（重なると、テスターの e2e が遅れて揺れる）。
//   bun scripts/queue-lock.ts <コマンド>...
// flock の無い所（macOS・Windows）と、テスターの中（MERGE_QUEUE_LOCKED）では、ロックを取らずに流す。
// テスターの外では、テスターの go と同じメモリの上限を付けて流す（scripts/mem-cap.ts。Windows は scripts/win-job.ts）
import { spawnSync } from "node:child_process"
import { commonDir } from "./git-main"
import { capped } from "./mem-cap"
import { GO_MEM_GB, queueLock } from "./merge-queue"
import { capSelf } from "./win-job"

const cmd = process.argv.slice(2)
if (cmd.length === 0) {
  console.error("bun scripts/queue-lock.ts <コマンド>...")
  process.exit(2)
}

if (process.platform === "win32") capSelf(GO_MEM_GB)

const hasFlock = spawnSync("flock", ["--version"], { stdio: "ignore" }).status === 0
const run = (argv: string[]) => spawnSync(argv[0] ?? "", argv.slice(1), { stdio: "inherit" }).status ?? 1

if (!hasFlock || process.env.MERGE_QUEUE_LOCKED === "1") process.exit(run(cmd))

const lock = queueLock(commonDir(process.cwd()))
if (spawnSync("flock", ["-n", lock, "true"]).status !== 0)
  console.error("テスターがテストを流しているので、終わるまで待ってから流す")
process.exit(run(["flock", lock, ...capped(cmd, GO_MEM_GB)]))
