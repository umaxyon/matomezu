// 画面の伝言（物の無い所を囲んだ伝言）を、画面レコードに付ける所: 画面レコードを引き、無ければ作ってから行う

import { useMemo } from "react"
import type { MessageKey } from "../../../core/i18n/i18n"
import type { ArgsOf } from "../../../core/perform"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { useRecordReader } from "../../../ui/record-hooks"
import { type AnnotationActionId, useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { SCREEN_RECORD, screenRecordIn } from "../screen-record"
import { useAnchoredRecords, useHeldRegions } from "../stand/anchor-context"
import { usePerformOrToast } from "../utils/annotation-hooks"
import { refusalMessage } from "../utils/refusal"
import { isScreenOn, type NoteOn, noteStepsOf, noteToOf } from "."

const SCREEN_RECORD_ONLY = [SCREEN_RECORD.id]

// 伝言の付く所 on が画面なら、その画面レコードの id（無ければ・画面でなければ undefined）
export function useScreenRecord(on: NoteOn): string | undefined {
  const read = useRecordReader(SCREEN_RECORD_ONLY)
  return isScreenOn(on) ? screenRecordIn(read, on.screen) : undefined
}

// 伝言の付く所 on に、アノテーションが対象のアクションを行う関数（行えたら true。断られたら断りをトーストに出して false）。
// screenRecord は画面の画面レコードの id（useScreenRecord）。画面で画面レコードがまだ無ければ、作るアクションと 1 つのアクションバルクで行う。
// refused は断りの理由が無いときの文言の鍵
export function useRunOnNote(
  on: NoteOn,
  screenRecord: string | undefined,
  refused: MessageKey,
): <Id extends AnnotationActionId>(action: Id, args: ArgsOf<Id>) => boolean {
  const run = usePerformOrToast(refused)
  const { runBulk, showToast } = useActions()
  const catalog = useCoreCatalog()
  return (action, args) => {
    const to = noteToOf(on, screenRecord)
    if (to !== undefined) return run(action, args, to) !== false
    const done = runBulk(noteStepsOf(on, screenRecord, action, args))
    if (!done.ok) showToast({ kind: "warn", message: refusalMessage(catalog, done as never, refused) })
    return done.ok
  }
}

// 描いている所の、伝言を出すレコード: アンカーが名指しているレコードと、描いている画面（画面を名乗る画面区画）の画面レコード（同じ物は 1 つ）
export function useNotedRecordsHere(): readonly AnnotatedRecord[] {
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
