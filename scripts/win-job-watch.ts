// scripts/win-job.ts の見張りのスレッド
import { dlopen, FFIType, ptr } from "bun:ffi"
import { spawnSync } from "node:child_process"
import { existsSync, writeSync } from "node:fs"
import { dirname, join } from "node:path"
import { workerData } from "node:worker_threads"
import { type JobHandles, kernel32, msysParents, peakMB } from "./win-job"

const { job, port, gb } = workerData as JobHandles
const k = kernel32()
const nt = dlopen("ntdll.dll", {
  NtQueryInformationProcess: {
    args: [FFIType.i64, FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr],
    returns: FFIType.i32,
  },
}).symbols

const SYNCHRONIZE = 0x100000
const QUERY_LIMITED = 0x1000
const MSG_JOB_MEMORY_LIMIT = 10
// 上限で止めたときの終わりのコード（Linux の OOM で止められたときと同じ 128+9）と、親が終わって止めたとき（128+15）
const CODE_MEMORY = 137
const CODE_PARENT = 143

const parentOf = (h: bigint): number => {
  const info = new BigUint64Array(6)
  return nt.NtQueryInformationProcess(h, 0, ptr(info), 48, null) === 0 ? Number(info[5]) : 0
}
const startedAt = (h: bigint): bigint => {
  const t = new BigUint64Array(4)
  return k.GetProcessTimes(h, ptr(t), ptr(t, 8), ptr(t, 16), ptr(t, 24)) ? (t[0] ?? 0n) : 0n
}

// プロセスの実行ファイルのパス
const imageOf = (h: bigint): string => {
  const text = new Uint16Array(1024)
  const length = new Uint32Array([text.length])
  if (!k.QueryFullProcessImageNameW(h, 0, ptr(text), ptr(length))) return ""
  return new TextDecoder("utf-16le").decode(text.subarray(0, length[0]))
}

// Git Bash（msys）の物どうしの親子。msys はコマンドを起こすとき途中のプロセスを入れ替えるので、Windows の親は起こしてすぐ消え、
// Windows の表だけでは外の bash に届かない（taskkill /T が bun を残すのも同じわけ）。bash の隣の ps.exe に、msys の表を聞く
let msys: Map<number, number> | undefined
function msysParent(pid: number, image: string): number | undefined {
  const ps = join(dirname(image), "ps.exe")
  if (!existsSync(join(dirname(image), "msys-2.0.dll")) || !existsSync(ps)) return undefined
  msys ??= msysParents(spawnSync(ps, ["-a", "-l"], { encoding: "utf8", timeout: 5000, windowsHide: true }).stdout ?? "")
  return msys.get(pid)
}

// 今居る先祖のハンドル。親の pid が使い回されていたら（子より後に始まっていたら）そこで止める
function ancestors(): { pid: number; handle: bigint }[] {
  const out: { pid: number; handle: bigint }[] = []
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
    out.push({ pid, handle })
    childStart = start
    pid = msysParent(pid, imageOf(handle)) ?? parentOf(handle)
  }
  return out
}

const stop = (why: string, code: number) => {
  try {
    writeSync(2, `\nmem-cap: ${why} peak=${peakMB(k, job)}MB max=${gb}GB\n`)
  } catch {}
  k.TerminateJobObject(job, code)
}

const parents = ancestors()
const message = new Uint32Array(1)
const key = new BigUint64Array(1)
const overlapped = new BigUint64Array(1)
setInterval(() => {
  while (k.GetQueuedCompletionStatus(port, ptr(message), ptr(key), ptr(overlapped), 0))
    if (message[0] === MSG_JOB_MEMORY_LIMIT) return stop("メモリの上限に達したので止めた", CODE_MEMORY)
  const gone = parents.find(p => k.WaitForSingleObject(p.handle, 0) === 0)
  if (gone) stop(`起こした親（pid ${gone.pid}）が終わったので止めた`, CODE_PARENT)
}, 200)
