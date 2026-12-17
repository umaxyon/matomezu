// 通知の本文や利用者の頼みの印と分けて添える、受け手ごとの指示。長いときは全文の読み方を返す。
import type { CoreCatalog } from "../../../core/core-catalog"
import { splitId } from "../../../core/names"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"

interface Notice {
  event: string
  room: string
  ai: string
  model: string
  admin: boolean
}
declare module "../../../core/catalog" {
  interface SubjectExtras {
    aiInstructions?: {
      reads: readonly SubjectId[]
      forNotice(notice: Notice, read: RecordReader): { text: string; short: string } | undefined
    }
  }
}
export function instructionsIn(catalog: CoreCatalog, source: RecordSource, notice: Notice) {
  const lines = []
  for (const subject of catalog.subjects.values()) {
    const instructions = subject.aiInstructions
    if (!instructions) continue
    const part = instructions.forNotice(notice, readerOf(catalog, source, instructions.reads))
    if (part) lines.push({ plugin: splitId(subject.id).owner, ...part })
  }
  return lines
}
