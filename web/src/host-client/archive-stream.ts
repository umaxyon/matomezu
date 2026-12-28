// プロジェクトのエクスポートとインポートのHTTP レスポンスの本文を読む（常駐の archive_steps.go）: 1 行ずつの JSON で、進み具合の行が続き、進み具合でない行が答え。
// 答えの後ろに続く中身（エクスポートの zip）は、読まずに返す。答えの前に終わった本文は null

import type { ArchiveProgress } from "../store/host-state"
import { ARCHIVE_PROGRESS } from "./server-schemas"

const NEWLINE = 10

export async function readArchiveAnswer(
  res: Response,
  told: ((progress: ArchiveProgress) => void) | undefined,
): Promise<{ answer: unknown; rest: ReadableStream<Uint8Array<ArrayBuffer>> } | null> {
  const reader = (res.body as ReadableStream<Uint8Array<ArrayBuffer>> | null)?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let held = new Uint8Array()
  for (;;) {
    const end = held.indexOf(NEWLINE)
    if (end < 0) {
      const { value, done } = await reader.read()
      if (done) return null
      const joined = new Uint8Array(held.length + value.length)
      joined.set(held)
      joined.set(value, held.length)
      held = joined
      continue
    }
    const line: unknown = JSON.parse(decoder.decode(held.subarray(0, end)))
    held = held.slice(end + 1)
    const progress = ARCHIVE_PROGRESS.safeParse(line)
    if (progress.success) {
      told?.(progress.data)
      continue
    }
    const first = held
    const rest = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start: c => {
        if (first.length > 0) c.enqueue(first)
      },
      pull: async c => {
        const { value, done } = await reader.read()
        if (done) c.close()
        else c.enqueue(value)
      },
      cancel: reason => reader.cancel(reason),
    })
    return { answer: line, rest }
  }
}
