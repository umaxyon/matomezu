// bun test の preload（bunfig.toml）。Windows では、bun test のプロセスに、子まで合わせたメモリの上限を付ける（scripts/win-job.ts）。
// --parallel は断る。まとめ役が preload を流さず、Windows はワーカーどうしを 1 つのジョブに入れさせないので、合計の上限を付けられない。
// Linux の上限は、呼ぶ側のスクリプトが付ける（scripts/mem-cap.ts）
import { capSelf } from "./win-job"

const TEST_GB = 8

if (process.platform === "win32") {
  if (process.env.BUN_TEST_WORKER_ID !== undefined)
    throw new Error(
      "Windows では bun test を --parallel で流さない（メモリの合計に上限を付けられない）。--parallel を外す",
    )
  capSelf(TEST_GB)
}
