// scripts/win-job.ts の見張りのスレッド
import { writeSync } from "node:fs"
import { workerData } from "node:worker_threads"
import { MEM_CAP_MARK } from "./mem-cap"
import { kernel32, peakMB, type Watched } from "./win-job"

const { job, gb, parents } = workerData as Watched
const k = kernel32()

// 終わりのコード。上限で止めたときは Linux の OOM で止められたときと同じ 128+9、親が終わって止めたときは 128+15
const CODE_MEMORY = 137
const CODE_PARENT = 143

const stop = (line: string, code: number) => {
  try {
    writeSync(2, `\n${MEM_CAP_MARK} ${line}\n`)
  } catch {}
  k.TerminateJobObject(job, code)
}

setInterval(() => {
  const peak = peakMB(k, job)
  // 頭の並びは、scripts/mem-cap.ts の capResult が読む形
  if (peak >= gb * 1024) stop(`peak=${peak}MB oom_kill=1 oom=1 max=${gb}GB メモリの上限に達したので止めた`, CODE_MEMORY)
  const gone = parents.find(p => k.WaitForSingleObject(p.handle, 0) === 0)
  if (gone) stop(`起こした親（pid ${gone.pid}）が終わったので止めた peak=${peak}MB`, CODE_PARENT)
}, 200)
