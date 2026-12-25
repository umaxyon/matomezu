// 描いている所で、付いたアノテーション（伝言・マーク）を出すレコードを引く
import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { useRecordReader } from "../../../ui/record-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { SCREEN_RECORD, screenRecordIn } from "../screen-record"
import { useAnchoredRecords, useHeldRegions } from "./anchor-context"

const SCREEN_RECORD_ONLY = [SCREEN_RECORD.id]

// 描いている所の、アノテーションを出せるレコード（付いていない物も）: アンカーが名指しているレコードと、描いている画面（画面を名乗る画面区画）の画面レコード（同じ物は 1 つ）
export function useRecordsHere(): readonly AnnotatedRecord[] {
  const anchored = useAnchoredRecords()
  const regions = useHeldRegions()
  const read = useRecordReader(SCREEN_RECORD_ONLY)
  const screenRecords = useMemo(
    () =>
      [...new Set(regions.flatMap(r => (r.screen ? [screenRecordIn(read, r.screen.about)] : [])))].filter(
        id => id !== undefined,
      ),
    [regions, read],
  )
  return useMemo(
    () => [
      ...anchored,
      ...screenRecords
        .filter(id => !anchored.some(r => r.subject === SCREEN_RECORD.id && r.id === id))
        .map(id => ({ subject: SCREEN_RECORD.id, id })),
    ],
    [anchored, screenRecords],
  )
}

// そのうち、種類 annotation のアノテーションが付いている物。レコードは何百件も並ぶことがあるので、付いていないレコードの分まで描く物と購読を作らない
export function useAnnotatedRecordsHere(annotation: string): readonly AnnotatedRecord[] {
  const here = useRecordsHere()
  return useMatomezuState(
    useShallow(s =>
      here.filter(r => s.recordAnnotations[r.subject]?.[r.id]?.some(a => a.annotation === annotation) ?? false),
    ),
  )
}
