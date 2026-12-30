// アンサーシートを、呼んだ時点のレコードから読む関数（描き直さない。描かなくなったあとに届いた物を、その時の答えに足すときに使う）
import { useCallback } from "react"
import { windowRow } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { useReadState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { NO_ANSWER_SHEET } from "./receipt"
import { ANSWER_SHEET, type AnswerSheet } from "./sheet"

// シート id（無ければ NO_ANSWER_SHEET）
export function useReadAnswerSheet(): (id: string) => AnswerSheet | typeof NO_ANSWER_SHEET {
  const read = useReadState()
  const def = useCoreCatalog().subjects.get(ANSWER_SHEET.id)
  return useCallback(
    id => {
      const row = def ? windowRow(def, read().records[ANSWER_SHEET.id]?.[id]) : NO_RECORD
      return row === NO_RECORD ? NO_ANSWER_SHEET : (row as AnswerSheet)
    },
    [read, def],
  )
}
