// 画面の伝言（物の無い所を囲んだ伝言）を、画面レコードに付ける所: 画面レコードを引き、無ければ作ってから行う
import type { MessageKey } from "../../../core/i18n/i18n"
import type { ArgsOf } from "../../../core/perform"
import { useMatomezuState } from "../../../ui/store-context"
import { type AnnotationActionId, useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { aboutKey, SCREEN_RECORD } from "../screen-record"
import { usePerformOrToast } from "../utils/annotation-hooks"
import { refusalMessage } from "../utils/refusal"
import { isScreenOn, type NoteOn, noteStepsOf, noteToOf } from "."

// 伝言の付く所 on が画面なら、その画面レコードの id（無ければ・画面でなければ undefined）
export function useScreenRecord(on: NoteOn): string | undefined {
  const key = isScreenOn(on) ? aboutKey(on.screen) : undefined
  return useMatomezuState(s => {
    if (key === undefined) return undefined
    for (const record of Object.values(s.records[SCREEN_RECORD.id] ?? {})) {
      const r = SCREEN_RECORD.record.safeParse(record)
      if (r.success && aboutKey(r.data.about) === key) return r.data.id
    }
    return undefined
  })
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
