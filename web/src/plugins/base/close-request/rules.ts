// クローズリクエストの決まり: 尋ねる時に、OK のあとの動きと、確かめの申告が要るかを、プラグイン（ワークフローなど）が答える口
import type { CoreCatalog } from "../../../core/core-catalog"
import type { WorkKey } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"

// OK のあと: 閉じる（OK で作業のレコードが閉じる）・AI が閉じる（OK 済みになり、AI が取り込んで閉じる）・もう一度尋ねる（OK 済みになり、AI が取り込んでから尋ね直す）
export const AFTER_OK = ["close", "ai-closes", "ask-again"] as const
export type AfterOk = (typeof AFTER_OK)[number]

export interface CloseRequestRules {
  readonly afterOk: AfterOk
  // 確かめた事・確かめていない事（checked・unchecked）を添えないと断る
  readonly report: boolean
}

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // ワークルーム workroom が作業 work について尋ねるときの決まり。read は reads の種類だけを読める読み口。
    // 答える種類が無ければ、閉じる・申告は要らない。いくつも答えれば、閉じる以外を答えた最初の物の OK のあとと、どれかが要るとした申告
    aiCloseRequestRules?: {
      reads: readonly SubjectId[]
      rulesFor(workroom: string, work: WorkKey, read: RecordReader): CloseRequestRules
    }
  }
}

// 機能台帳 catalog で、クローズリクエストの決まりを答えるのに読む種類
export const closeRequestRulesReadsOf = (catalog: CoreCatalog): readonly string[] => [
  ...new Set([...catalog.subjects.values()].flatMap(s => s.aiCloseRequestRules?.reads ?? [])),
]

// 読み口 read から、ワークルーム workroom が作業 work について尋ねるときの決まり
export function closeRequestRulesIn(
  catalog: CoreCatalog,
  read: RecordReader,
  workroom: string,
  work: WorkKey,
): CloseRequestRules {
  let afterOk: AfterOk = "close"
  let report = false
  for (const subject of catalog.subjects.values()) {
    const port = subject.aiCloseRequestRules
    if (!port) continue
    const got = port.rulesFor(workroom, work, read)
    if (afterOk === "close") afterOk = got.afterOk
    report ||= got.report
  }
  return { afterOk, report }
}
