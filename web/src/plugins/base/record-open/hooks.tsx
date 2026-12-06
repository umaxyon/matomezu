// レコードの開き方の値の形と、種類の開き方を引くフック
import { useLayout, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import type { Choice } from "../utils/ChoiceBubble"
import { openerOf } from "./openers"
import { RECORD_OPENERS } from "./slots"

// 開くレコード: 種類 kind と id、その親 of（親の無いレコード・親を知らないときは NO_RECORD_PARENT）
export const NO_RECORD_PARENT = "none"
export interface RecordRef {
  kind: string
  id: string
  of: { kind: string; id: string } | typeof NO_RECORD_PARENT
}

// レコードを開く関数の答え: 開いた（opened）か、開き方を選ばせる物の並び
export type RecordOpened = "opened" | readonly Choice[]

// 開き方: レコードを開く関数を返すフックと、その名前を画面の持つ物から作る関数を返すフック（任意）
export interface RecordOpener {
  useOpen: () => (ref: RecordRef) => RecordOpened
  useLabel?: () => (ref: RecordRef) => string | undefined
}

// 種類 kind の開き方（置かれていなければ undefined）
export function useRecordOpener(kind: string): RecordOpener | undefined {
  const placed: readonly string[] = useLayout().slots[RECORD_OPENERS] ?? []
  const widgets = useUiCatalog().widgets
  return openerOf(placed, widgets, kind, "recordOpener")
}

// 種類 kind の開き方のフック（useOpen・useLabel）を呼ぶ所を包むときの、止めた物（開き方は、その種類を持つプラグインが置く）
export const openerOrigin = (kind: string) => ({ kind: kit.name("record-opener"), id: kind })
