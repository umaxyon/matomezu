// クローズリクエストの決まり: 尋ねる時に、OK のあとの動きと、確かめた事・確かめていない事が要るかを、プラグイン（ワークフローなど）が答える口
import type { CoreCatalog } from "../../../core/core-catalog"
import type { WorkKey } from "../../../core/folders"
import type { RecordReader } from "../../../core/record-source"
import { narrowed } from "../utils/record-readers"

// OK のあと（並びは弱い順）: 閉じる（OK で作業のレコードが閉じる）・AI が閉じる（OK 済みになり、AI が取り込んで閉じる）・もう一度尋ねる（OK 済みになり、AI が取り込んでから尋ね直す）
export const AFTER_OK = ["close", "ai-closes", "ask-again"] as const
export type AfterOk = (typeof AFTER_OK)[number]

type DeliveryStatus = "no-changes" | "delivered"

export interface CloseRequestRules {
  readonly afterOk: AfterOk
  // 確かめた事・確かめていない事（checked・unchecked）を添えないと断る
  readonly asksChecks: boolean
  // 今は尋ねられないわけ（作業を閉じるアクションが断る時。尋ねるのを断り、AI に渡す）
  readonly refusal?: string
  // 取り込みの OK を受けて再度尋ねる場合には適用しない
  readonly deliveryRequired?: string
}

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // ワークルーム workroom が作業 work について尋ねるときの決まり。read は reads の種類だけを読める読み口。
    // 答える種類が無ければ、閉じる・申告は要らない。いくつも答えれば、OK のあとは強い方（もう一度尋ねる・AI が閉じる・閉じるの順）、申告はどれかが要るとすれば要る、断りは最初の物
    aiCloseRequestRules?: {
      reads: readonly SubjectId[]
      rulesFor(workroom: string, work: WorkKey, read: RecordReader, status?: DeliveryStatus): CloseRequestRules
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
  status?: DeliveryStatus,
): CloseRequestRules {
  let afterOk: AfterOk = "close"
  let asksChecks = false
  let deliveryRequired: string | undefined
  let refusal: string | undefined
  for (const subject of catalog.subjects.values()) {
    const port = subject.aiCloseRequestRules
    if (!port) continue
    const got = port.rulesFor(workroom, work, narrowed(read, port.reads), status)
    if (AFTER_OK.indexOf(got.afterOk) > AFTER_OK.indexOf(afterOk)) afterOk = got.afterOk
    asksChecks ||= got.asksChecks
    deliveryRequired ??= got.deliveryRequired
    refusal ??= got.refusal
  }
  return {
    afterOk,
    asksChecks,
    ...(deliveryRequired ? { deliveryRequired } : {}),
    ...(refusal === undefined ? {} : { refusal }),
  }
}
