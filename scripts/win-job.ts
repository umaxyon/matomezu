// Windows で、テストを流すプロセスを、メモリの上限の付いたジョブ オブジェクトに入れる（Linux の上限は scripts/mem-cap.ts）。
// ジョブには、入れたあとに起こした子と孫もみな入り、上限は全部の合計に掛かる。ジョブのハンドルはこのプロセスだけが持つので、
// このプロセスがどう終わっても（taskkill でも）、OS がジョブを閉じて、中に残った物をみな止める。
// 見張り（scripts/win-job-watch.ts）は別のスレッドで動き、次のどちらかでジョブごと止める。テストが回り続けていても効く
//   メモリの確保が上限で断られた（bun は断られると、止まらずに固まることがある）
//   起こした親（volta の bun・bash・AI のプログラムなど、起こした時に居た先祖）のどれかが終わった
import { dlopen, FFIType, ptr } from "bun:ffi"
import { Worker } from "node:worker_threads"

const { i64, u32, i32, ptr: pointer } = FFIType

export const kernel32 = () =>
  dlopen("kernel32.dll", {
    CreateJobObjectW: { args: [pointer, pointer], returns: i64 },
    SetInformationJobObject: { args: [i64, i32, pointer, u32], returns: i32 },
    QueryInformationJobObject: { args: [i64, i32, pointer, u32, pointer], returns: i32 },
    AssignProcessToJobObject: { args: [i64, i64], returns: i32 },
    TerminateJobObject: { args: [i64, u32], returns: i32 },
    CreateIoCompletionPort: { args: [i64, i64, i64, u32], returns: i64 },
    GetQueuedCompletionStatus: { args: [i64, pointer, pointer, pointer, u32], returns: i32 },
    GetCurrentProcess: { args: [], returns: i64 },
    OpenProcess: { args: [u32, i32, u32], returns: i64 },
    CloseHandle: { args: [i64], returns: i32 },
    WaitForSingleObject: { args: [i64, u32], returns: u32 },
    QueryFullProcessImageNameW: { args: [i64, u32, pointer, pointer], returns: i32 },
    GetEnvironmentVariableW: { args: [pointer, pointer, u32], returns: u32 },
    SetEnvironmentVariableW: { args: [pointer, pointer], returns: i32 },
    GetProcessTimes: { args: [i64, pointer, pointer, pointer, pointer], returns: i32 },
  }).symbols

// JOBOBJECT_EXTENDED_LIMIT_INFORMATION（64 ビット）の大きさと、使う欄の位置
const LIMIT_INFO = { size: 144, flags: 16, jobMemory: 120, peakJobMemory: 136 }
const EXTENDED_LIMIT_CLASS = 9
const COMPLETION_PORT_CLASS = 7
const LIMIT_JOB_MEMORY = 0x200
const LIMIT_KILL_ON_JOB_CLOSE = 0x2000

export type JobHandles = { job: bigint; port: bigint; gb: number }

// ジョブが今までに使ったメモリの最大（MB）
export function peakMB(k: ReturnType<typeof kernel32>, job: bigint): number {
  const info = new Uint8Array(LIMIT_INFO.size)
  if (!k.QueryInformationJobObject(job, EXTENDED_LIMIT_CLASS, ptr(info), info.length, null)) return 0
  return Number(new DataView(info.buffer).getBigUint64(LIMIT_INFO.peakJobMemory, true) / 1048576n)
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

// 入れたジョブの覚え。bun test --isolate はファイルごとに JS の世界（process.env とスレッドも）を作り直して preload を流し直すので、
// OS の側の環境変数に置く。子は process.env を継ぐので、これは継がない（継いでも pid が合わない）
const NOTE = "MATOMEZU_TEST_JOB"
const wide = (s: string) => new Uint8Array(Buffer.from(`${s}\0`, "utf16le"))

function noted(k: ReturnType<typeof kernel32>): JobHandles | undefined {
  const text = new Uint16Array(128)
  const n = k.GetEnvironmentVariableW(ptr(wide(NOTE)), ptr(text), text.length)
  const [pid, job, port, gb] = new TextDecoder("utf-16le").decode(text.subarray(0, n)).split(":")
  if (pid !== String(process.pid) || !job || !port || !gb) return undefined
  return { job: BigInt(job), port: BigInt(port), gb: Number(gb) }
}

const watch = (handles: JobHandles) =>
  new Worker(new URL("./win-job-watch.ts", import.meta.url), { workerData: handles }).unref()

// 自分を、合計 gb までのジョブに入れて見張りを付ける。入れられなければ投げる（上限なしで流し始めないように）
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
  const job = k.CreateJobObjectW(null, null)
  must(job, "CreateJobObject")
  const info = new Uint8Array(LIMIT_INFO.size)
  const view = new DataView(info.buffer)
  view.setUint32(LIMIT_INFO.flags, LIMIT_JOB_MEMORY | LIMIT_KILL_ON_JOB_CLOSE, true)
  view.setBigUint64(LIMIT_INFO.jobMemory, BigInt(Math.round(gb * 1024)) * 1048576n, true)
  must(k.SetInformationJobObject(job, EXTENDED_LIMIT_CLASS, ptr(info), info.length), "SetInformationJobObject")
  const port = k.CreateIoCompletionPort(-1n, 0n, 0n, 1)
  must(port, "CreateIoCompletionPort")
  const assoc = new BigInt64Array([0n, port])
  must(k.SetInformationJobObject(job, COMPLETION_PORT_CLASS, ptr(assoc), 16), "completion port")
  must(k.AssignProcessToJobObject(job, k.GetCurrentProcess()), "AssignProcessToJobObject")
  k.SetEnvironmentVariableW(ptr(wide(NOTE)), ptr(wide([process.pid, job, port, gb].join(":"))))
  watch({ job, port, gb })
}
