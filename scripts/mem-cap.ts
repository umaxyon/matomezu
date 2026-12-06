// 重いテストと参加する AI のセッションを、メモリの上限の中で動かす。上限を超えると、その中のプロセスだけが止められ、WSL などの機械の全体は落ちない。
// systemd のユーザーのスコープ（systemd-run --user --scope）を、上限を付けた枠（slice）に入れる。枠は 2 つで、どちらも matomezu.slice の下にあり、
// matomezu.slice が全体の合計を縛る。テストの枠（テスターと、テスターの外で流す全部のテストと、integration の常駐 scripts/integration-dev.ts）と、セッションの枠（AI のセッションと、そこから流す物）。
// テストの枠には CPU の上限も置き、機械のコアの 1/3 を、ほかの物（WSL なら Windows の側も）に残す（TESTS_CPU_SHARE）。
// 枠の上限は、使う前に毎回 systemctl --user set-property --runtime で置く（/run に置かれ、機械を起動し直すと消える）。
// 段ごとの上限（capped の gb）は、枠の中で、その段だけが使い切らないように付ける。
// 使えない所（macOS・Windows・systemd の無い Linux）では上限を付けずに流す。
// capped で流し終えたら、使ったメモリの最大と、上限で止められた数を、標準エラーに 1 行（MEM_CAP_MARK で始まる）書く。
//   bun scripts/mem-cap.ts <GB> <コマンド>...       テストの枠の中で、gb の上限を付けて流す
//   bun scripts/mem-cap.ts --prepare <枠>            枠の上限を置き、枠の名前を書く（scripts/relay-log/relay.sh がセッションを起こす前に使う）
import { spawnSync } from "node:child_process"
import { cpus } from "node:os"

export const MEM_CAP_MARK = "mem-cap:"

export const ALL = { slice: "matomezu.slice", gb: 34 }
export const SLICES = {
  tests: { slice: "matomezu-tests.slice", gb: 22 },
  sessions: { slice: "matomezu-sessions.slice", gb: 12 },
} as const
type SliceName = keyof typeof SLICES

// テストの枠が使ってよいコアの割合。テスターは go test と e2e を同時に流すので、上限が無いと重なる間に全部のコアを使い切る
export const TESTS_CPU_SHARE = 2 / 3

let usable: boolean | undefined
export function capUsable(): boolean {
  usable ??=
    process.platform === "linux" &&
    spawnSync("systemd-run", ["--user", "--scope", "--quiet", "true"], { stdio: "ignore" }).status === 0
  return usable
}

// 枠 name に置く上限（systemctl set-property の値）。cores は機械のコアの数（bun test の中では availableParallelism が小さく出るので、cpus の数で数える）
export function sliceLimits(name: SliceName, cores: number): string[] {
  const mem = [`MemoryMax=${SLICES[name].gb}G`, "MemorySwapMax=0"]
  if (name !== "tests") return mem
  return [...mem, `CPUQuota=${Math.max(1, Math.floor(cores * TESTS_CPU_SHARE)) * 100}%`]
}

const setLimit = (slice: string, limits: string[]) =>
  spawnSync("systemctl", ["--user", "set-property", "--runtime", slice, ...limits], { stdio: "ignore" }).status === 0

// 枠と、その上の matomezu.slice に上限を置く。置けたか
function prepareSlice(name: SliceName): boolean {
  return (
    setLimit(ALL.slice, [`MemoryMax=${ALL.gb}G`, "MemorySwapMax=0"]) &&
    setLimit(SLICES[name].slice, sliceLimits(name, cpus().length))
  )
}

// スコープの中の bash が、コマンドを流したあとに自分の cgroup の memory.peak と memory.events の oom_kill を書く
const epilogue = (gb: number) =>
  `"$@"; s=$?; cg=/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup); echo "${MEM_CAP_MARK} peak=$(( $(cat $cg/memory.peak 2>/dev/null || echo 0) / 1048576 ))MB oom_kill=$(awk '/^oom_kill /{print $2}' $cg/memory.events 2>/dev/null || echo 0) max=${gb}GB" >&2; exit $s`

// cmd を、テストの枠の中で gb の上限を付けて流す形にする（使えない所では cmd のまま）。
// OOMPolicy=continue: 止めるのは上限を超えた時に選ばれたプロセスだけにし、残りの bash が記録を書けるようにする
export function capped(cmd: string[], gb: number, can = capUsable() && prepareSlice("tests")): string[] {
  if (!can) return cmd
  return [
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    `--slice=${SLICES.tests.slice}`,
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

// cmd を、枠 name の中で動かす形にする（段ごとの上限は付けない。使えない所では cmd のまま）
export function inSlice(cmd: string[], name: SliceName, can = capUsable() && prepareSlice(name)): string[] {
  if (!can) return cmd
  return ["systemd-run", "--user", "--scope", "--quiet", `--slice=${SLICES[name].slice}`, ...cmd]
}

// 流した出力から、上限で止められたか（oom_kill が 1 以上）と使ったメモリの最大
export function capResult(out: string): { peakMB: number; oomKill: number; maxGB: number } | undefined {
  const m = new RegExp(`${MEM_CAP_MARK} peak=(\\d+)MB oom_kill=(\\d+) max=(\\d+)GB`).exec(out)
  if (!m) return undefined
  return { peakMB: Number(m[1]), oomKill: Number(m[2]), maxGB: Number(m[3]) }
}

if (import.meta.main) {
  const [first, ...rest] = process.argv.slice(2)
  if (first === "--prepare") {
    const name = rest[0]
    if (name !== "tests" && name !== "sessions") {
      console.error("bun scripts/mem-cap.ts --prepare <tests|sessions>")
      process.exit(2)
    }
    if (!capUsable() || !prepareSlice(name)) process.exit(1)
    console.log(SLICES[name].slice)
    process.exit(0)
  }
  if (!first || !/^\d+$/.test(first) || rest.length === 0) {
    console.error("bun scripts/mem-cap.ts <GB> <コマンド>...")
    process.exit(2)
  }
  if (!capUsable()) console.error("メモリの上限を付けられないので、そのまま流す")
  const [bin = "", ...args] = capped(rest, Number(first))
  process.exit(spawnSync(bin, args, { stdio: "inherit" }).status ?? 1)
}
