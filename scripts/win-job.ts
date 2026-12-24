// Windows で、テストを流すプロセスを、メモリの上限の付いたジョブ オブジェクトに入れる（Linux の上限は scripts/mem-cap.ts）。
// ジョブには、入れたあとに起こした子と孫もみな入り、上限は全部の合計（コミットした量）に掛かる。ジョブのハンドルは入れたプロセスだけが持つので、
// そのプロセスがどう終わっても（taskkill でも）、OS がジョブを閉じて、中に残った物をみな止める。
// 見張り（scripts/win-job-watch.ts）は別のスレッドで動き、次のどちらかでジョブごと止める。テストが回り続けていても効く
//   メモリの確保が上限で断られた（bun は断られると、止まらずに固まることがある）
//   起こした親のどれかが終わった。入れた時に居た先祖を、辿れる一番上（端末や AI のプログラム）まで見る
import { dlopen, FFIType, ptr } from "bun:ffi"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { Worker } from "node:worker_threads"

const { i64, u32, i32, ptr: pointer } = FFIType

export const kernel32 = () =>
  dlopen("kernel32.dll", {
    CreateJobObjectW: { args: [pointer, pointer], returns: i64 },
    SetInformationJobObject: { args: [i64, i32, pointer, u32], returns: i32 },
    QueryInformationJobObject: { args: [i64, i32, pointer, u32, pointer], returns: i32 },
    AssignProcessToJobObject: { args: [i64, i64], returns: i32 },
    TerminateJobObject: { args: [i64, u32], returns: i32 },
    GetCurrentProcess: { args: [], returns: i64 },
    OpenProcess: { args: [u32, i32, u32], returns: i64 },
    CloseHandle: { args: [i64], returns: i32 },
    WaitForSingleObject: { args: [i64, u32], returns: u32 },
    QueryFullProcessImageNameW: { args: [i64, u32, pointer, pointer], returns: i32 },
    GetEnvironmentVariableW: { args: [pointer, pointer, u32], returns: u32 },
    SetEnvironmentVariableW: { args: [pointer, pointer], returns: i32 },
    GetProcessTimes: { args: [i64, pointer, pointer, pointer, pointer], returns: i32 },
  }).symbols
type Kernel = ReturnType<typeof kernel32>

// JOBOBJECT_EXTENDED_LIMIT_INFORMATION（64 ビット）の大きさと、使う値の位置
const LIMIT_INFO = { size: 144, flags: 16, jobMemory: 120, peakJobMemory: 136 }
const EXTENDED_LIMIT_CLASS = 9
const LIMIT_JOB_MEMORY = 0x200
const LIMIT_KILL_ON_JOB_CLOSE = 0x2000
const MB = 1048576

const SYNCHRONIZE = 0x100000
const QUERY_LIMITED = 0x1000

type Parent = { pid: number; handle: bigint }
export type Watched = { job: bigint; gb: number; parents: Parent[] }

// ジョブの合計の最大（MB）。上限で断られた確保も数えるので、断られたあとは上限を超えた値になる
export function peakMB(k: Kernel, job: bigint): number {
  const info = new Uint8Array(LIMIT_INFO.size)
  if (!k.QueryInformationJobObject(job, EXTENDED_LIMIT_CLASS, ptr(info), info.length, null)) return 0
  return Number(new DataView(info.buffer).getBigUint64(LIMIT_INFO.peakJobMemory, true) / BigInt(MB))
}

// msys の ps の出力から、Windows の pid ごとの、msys の親の Windows の pid（親が表に無い物は入れない）
export function msysParents(out: string): Map<number, number> {
  const rows = [...out.matchAll(/^\s*[A-Z]?\s*(\d+)\s+(\d+)\s+\d+\s+(\d+)\s/gm)].map(m => m.slice(1, 4).map(Number))
  const winOf = new Map(rows.map(([pid = 0, , win = 0]) => [pid, win]))
  return new Map(
    rows.flatMap(([, ppid = 0, win = 0]) => {
      const parent = winOf.get(ppid)
      return parent === undefined ? [] : [[win, parent] as const]
    }),
  )
}

// 今居る先祖のハンドル。親の pid が使い回されていたら（子より後に始まっていたら）そこで止める。
// もう終わっている先祖は数えずに、その上へ辿る。誰かがハンドルを持つ間は、終わったプロセスも開ける（explorer.exe の親など）
function ancestors(k: Kernel): Parent[] {
  const nt = dlopen("ntdll.dll", {
    NtQueryInformationProcess: { args: [i64, i32, pointer, u32, pointer], returns: i32 },
  }).symbols
  const windowsParent = (h: bigint): number => {
    const info = new BigUint64Array(6)
    return nt.NtQueryInformationProcess(h, 0, ptr(info), 48, null) === 0 ? Number(info[5]) : 0
  }
  const startedAt = (h: bigint): bigint => {
    const t = new BigUint64Array(4)
    return k.GetProcessTimes(h, ptr(t), ptr(t, 8), ptr(t, 16), ptr(t, 24)) ? (t[0] ?? 0n) : 0n
  }
  const imageOf = (h: bigint): string => {
    const text = new Uint16Array(1024)
    const length = new Uint32Array([text.length])
    if (!k.QueryFullProcessImageNameW(h, 0, ptr(text), ptr(length))) return ""
    return new TextDecoder("utf-16le").decode(text.subarray(0, length[0]))
  }
  // Git Bash（msys）の物どうしの親子。msys はコマンドを起こすとき途中のプロセスを入れ替えるので、Windows の親は起こしてすぐ消え、
  // Windows の表だけでは外の bash に届かない（taskkill /T が bun を残すのも同じわけ）。bash の隣の ps.exe に、msys の表を聞く
  let msys: Map<number, number> | undefined
  const msysParent = (pid: number, image: string): number | undefined => {
    const ps = join(dirname(image), "ps.exe")
    if (!existsSync(join(dirname(image), "msys-2.0.dll")) || !existsSync(ps)) return undefined
    msys ??= msysParents(
      spawnSync(ps, ["-a", "-l"], { encoding: "utf8", timeout: 5000, windowsHide: true }).stdout ?? "",
    )
    return msys.get(pid)
  }

  const out: Parent[] = []
  let pid = process.ppid
  let childStart = startedAt(k.GetCurrentProcess())
  while (pid > 4 && out.length < 32) {
    const handle = k.OpenProcess(SYNCHRONIZE | QUERY_LIMITED, 0, pid)
    if (!handle) break
    const start = startedAt(handle)
    if (start > childStart) {
      k.CloseHandle(handle)
      break
    }
    const above = msysParent(pid, imageOf(handle)) ?? windowsParent(handle)
    if (k.WaitForSingleObject(handle, 0) === 0) k.CloseHandle(handle)
    else out.push({ pid, handle })
    childStart = start
    pid = above
  }
  return out
}

// 入れたジョブの覚え。bun test --isolate はファイルごとに JS の世界（process.env とスレッドも）を作り直して preload を流し直すので、
// OS の側の環境変数に置く。子は process.env を継ぐので、これは継がない（継いでも pid が合わない）
const NOTE = "MATOMEZU_TEST_JOB"
const wide = (s: string) => new Uint8Array(Buffer.from(`${s}\0`, "utf16le"))

function noted(k: Kernel): Watched | undefined {
  const name = wide(NOTE)
  const text = new Uint16Array(2048)
  const n = k.GetEnvironmentVariableW(ptr(name), ptr(text), text.length)
  if (n === 0 || n >= text.length) return undefined
  const [pid, job, gb, ...parents] = new TextDecoder("utf-16le").decode(text.subarray(0, n)).split(" ")
  if (pid !== String(process.pid) || !job || !gb) return undefined
  return {
    job: BigInt(job),
    gb: Number(gb),
    parents: parents.map(p => {
      const [of = "0", handle = "0"] = p.split(":")
      return { pid: Number(of), handle: BigInt(handle) }
    }),
  }
}

function note(k: Kernel, w: Watched): void {
  const name = wide(NOTE)
  const value = wide([process.pid, w.job, w.gb, ...w.parents.map(p => `${p.pid}:${p.handle}`)].join(" "))
  k.SetEnvironmentVariableW(ptr(name), ptr(value))
}

const watch = (w: Watched) => new Worker(new URL("./win-job-watch.ts", import.meta.url), { workerData: w }).unref()

// 自分を、合計 gb までのジョブに入れて見張りを付ける。入れられなければ投げる（上限なしで流し始めないように）。
export function capSelf(gb: number): void {
  const k = kernel32()
  const before = noted(k)
  if (before) {
    watch(before)
    return
  }
  const must = (ok: number | bigint, what: string) => {
    if (!ok) throw new Error(`テストにメモリの上限を付けられなかった（${what}）。上限なしでは流さない`)
  }
  // ジョブに入れる前に調べる（調べる間に親が終わっても、残りの先祖で気づけるように早く）
  const parents = ancestors(k)
  if (parents.length === 0) console.error("起こした親が見つからないので、親が終わっても止まらない")
  const job = k.CreateJobObjectW(null, null)
  must(job, "CreateJobObject")
  const info = new Uint8Array(LIMIT_INFO.size)
  const view = new DataView(info.buffer)
  view.setUint32(LIMIT_INFO.flags, LIMIT_JOB_MEMORY | LIMIT_KILL_ON_JOB_CLOSE, true)
  view.setBigUint64(LIMIT_INFO.jobMemory, BigInt(Math.round(gb * 1024)) * BigInt(MB), true)
  must(k.SetInformationJobObject(job, EXTENDED_LIMIT_CLASS, ptr(info), info.length), "SetInformationJobObject")
  must(k.AssignProcessToJobObject(job, k.GetCurrentProcess()), "AssignProcessToJobObject")
  const watched = { job, gb, parents }
  note(k, watched)
  watch(watched)
}
