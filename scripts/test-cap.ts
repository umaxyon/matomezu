// bun test の preload（bunfig.toml）。Windows では、流す bun test のプロセスごとに、子まで合わせたメモリの上限を付ける（scripts/win-job.ts）。
// Linux の上限は、呼ぶ側のスクリプトが付ける（scripts/mem-cap.ts）
import { capSelf } from "./win-job"

const TEST_GB = 8

if (process.platform === "win32") capSelf(TEST_GB)
