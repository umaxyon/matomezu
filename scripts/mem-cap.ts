// 重いテストを、メモリの上限を付けて流す。上限を超えると、その中のプロセスだけが止められ、WSL などの機械の全体は落ちない。
// systemd のユーザーのスコープ（systemd-run --user --scope）で cgroup の MemoryMax を掛ける。使えない所（macOS・Windows・systemd の無い Linux）では上限を付けずに流す。
// 流し終えたら、使ったメモリの最大と、上限で止められた数を、標準エラーに 1 行（MEM_CAP_MARK で始まる）書く。
//   bun scripts/mem-cap.ts <GB> <コマンド>...
import { spawnSync } from "node:child_process"

export const MEM_CAP_MARK = "mem-cap:"

let usable: boolean | undefined
export function capUsable(): boolean {
  usable ??=
    process.platform === "linux" &&
    spawnSync("systemd-run", ["--user", "--scope", "--quiet", "true"], { stdio: "ignore" }).status === 0
  return usable
}

// スコープの中の bash が、コマンドを流したあとに自分の cgroup の memory.peak と memory.events の oom_kill を書く
const epilogue = (gb: number) =>
  `"$@"; s=$?; cg=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup); echo "${MEM_CAP_MARK} peak=$(( $(cat $cg/memory.peak 2>/dev/null || echo 0) / 1048576 ))MB oom_kill=$(awk '/^oom_kill /{print $2}' $cg/memory.events 2>/dev/null || echo 0) max=${gb}GB" >&2; exit $s`

// cmd を、gb の上限を付けて流す形にする（使えない所では cmd のまま）。
// OOMPolicy=continue: 止めるのは上限を超えた時に選ばれたプロセスだけにし、残りの bash が記録を書けるようにする
export function capped(cmd: string[], gb: number, can = capUsable()): string[] {
  if (!can) return cmd
  return [
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    "-p",
    `MemoryMax=${gb}G`,
    "-p",
    "MemorySwapMax=0",
    "-p",
    "OOMPolicy=continue",
    "bash",
    "-c",
    epilogue(gb),
    "mem-cap",
    ...cmd,
  ]
}

// 流した出力から、上限で止められたか（oom_kill が 1 以上）と使ったメモリの最大
export function capResult(out: string): { peakMB: number; oomKill: number; maxGB: number } | undefined {
  const m = new RegExp(`${MEM_CAP_MARK} peak=(\\d+)MB oom_kill=(\\d+) max=(\\d+)GB`).exec(out)
  if (!m) return undefined
  return { peakMB: Number(m[1]), oomKill: Number(m[2]), maxGB: Number(m[3]) }
}

if (import.meta.main) {
  const [gb, ...cmd] = process.argv.slice(2)
  if (!gb || !/^\d+$/.test(gb) || cmd.length === 0) {
    console.error("bun scripts/mem-cap.ts <GB> <コマンド>...")
    process.exit(2)
  }
  if (!capUsable()) console.error("メモリの上限を付けられないので、そのまま流す")
  const [bin = "", ...args] = capped(cmd, Number(gb))
  process.exit(spawnSync(bin, args, { stdio: "inherit" }).status ?? 1)
}
