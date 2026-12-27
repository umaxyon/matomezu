// 伝言の付く所（ページ・レコード・ブック・画面）と、そこへ行うアクションの宛先

import type { BookOn } from "../../../core/book-annotation"
import type { ActionOn } from "../../../core/def/action"
import type { RecordOn } from "../../../core/record-annotation"
import type { UnfinishedOn } from "../../../core/unfinished"
import { type BulkStep, NO_ON } from "../../../store/actions"
import { aboutKey, SCREEN_RECORD, SCREEN_RECORD_ADD, type ScreenAbout } from "../screen-record"

// 物の無い所を囲んだ画面: スクリーンかダイアログの定義 screen と、その題名 title（画面レコードを作るときに渡す）。
// 伝言はその画面の画面レコードに付く。画面レコードが在るかは、送るときに引く（スタンドを開いてから、ほかの窓が作ることがある）
export interface ScreenOn {
  screen: ScreenAbout
  title: string
}
// スタンドの伝言が付く所: ページ page か、レコード（種類 subject の id record）か、ブックかブックの外のバインダ book か、画面（新しく書く伝言だけ）
export type NoteOn = { page: string } | RecordOn | BookOn | ScreenOn
export const isRecordOn = (on: NoteOn): on is RecordOn => "record" in on
export const isBookOn = (on: NoteOn): on is BookOn => "book" in on
export const isScreenOn = (on: NoteOn): on is ScreenOn => "screen" in on
// 伝言の宛先 on の、アノテーションの宛先（ページならその id、画面ならその画面レコード。画面レコードがまだ無ければ undefined）。
// screenRecord は、画面の画面レコードの id（無ければ undefined）
export const noteToOf = (on: NoteOn, screenRecord?: string): string | RecordOn | BookOn | undefined =>
  isScreenOn(on)
    ? screenRecord === undefined
      ? undefined
      : { subject: SCREEN_RECORD.id, record: screenRecord }
    : isRecordOn(on) || isBookOn(on)
      ? on
      : on.page
// 伝言の書きかけの向け先（伝言を付けるページかレコード。画面は、画面レコードが在っても無くても同じ向け先）
export const unfinishedOnOf = (on: NoteOn): UnfinishedOn =>
  isScreenOn(on)
    ? { record: { kind: SCREEN_RECORD.id, id: aboutKey(on.screen) } }
    : isRecordOn(on)
      ? { record: { kind: on.subject, id: on.record } }
      : isBookOn(on)
        ? { book: on.book }
        : { page: on.page }

// 伝言の宛先 on にアノテーションのアクション action を引数 args で行う、アクションバルクの並び（runBulk に渡す）。screenRecord は、画面の画面レコードの id（無ければ undefined）。
// 画面で画面レコードがまだ無ければ、作るアクションのあとに、作った画面レコードへ行う（fill）
export function noteStepsOf(on: NoteOn, screenRecord: string | undefined, action: string, args: unknown): BulkStep[] {
  if (!isScreenOn(on)) return [{ action, args, on: actionOnOf(on), fill: [] }]
  if (screenRecord !== undefined)
    return [{ action, args, on: { subject: SCREEN_RECORD.id, record: screenRecord }, fill: [] }]
  return [
    { action: SCREEN_RECORD_ADD.id, args: { about: on.screen, title: on.title }, on: NO_ON, fill: [] },
    {
      action,
      args,
      on: { subject: SCREEN_RECORD.id, record: NO_SCREEN_RECORD },
      fill: [{ into: "on.record", result: 0, path: "screenRecord" }],
    },
  ]
}
// 作る前の画面レコードの id の代わり（fill が作った画面レコードの id に置き換える）
const NO_SCREEN_RECORD = "none"
// ページかレコードかブックの on を、アクションの宛先（perform の on）にした物
const actionOnOf = (on: { page: string } | RecordOn | BookOn): ActionOn =>
  isRecordOn(on) ? { subject: on.subject, record: on.record } : on
