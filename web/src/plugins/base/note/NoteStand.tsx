// AI に伝えるスタンド: スクリーンのプラグイン状態 NOTE_STAND を、付けた物の最後の 1 つのそばに出す（新しく書く伝言は NewNote.tsx、付けた伝言は NoteEditor.tsx）。
// 新しく書く伝言は、付ける先が全部ページから消えるか、選んだ字が変わると、書きかけごと閉じる。付けた伝言が無くなったら黙って閉じる。
// ページの伝言は、そのページを出しているカレントのステージにだけ出す（ほかのページでは隠し、書きかけは残す。隠している間に窓を読み直しても戻る。note-unfinished.tsx）。
// レコードの伝言は、そのレコードを名指したアンカーのある所（道具を使うスクリーンか、カレントのステージ）に出す。
import { useEffect } from "react"
import type { BookOn } from "../../../core/book-annotation"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { RecordOn } from "../../../core/record-annotation"
import { NO_PAGE } from "../../../core/stage"
import { GONE } from "../../../core/text-span"
import { currentStageOf } from "../../../core/window"
import { usePluginState, useResetPluginState } from "../../../ui/plugin-state-hooks"
import { useStageHere } from "../../../ui/scope"
import { usePage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { aboutKey } from "../screen-record"
import { useAnchoredBooks, useHeldRegions } from "../stand/anchor-context"
import { useRecordsHere } from "../stand/annotated-records"
import { useAnnotationsOf, useBookAnnotationsOf, useRecordAnnotationsOf } from "../utils/annotation-hooks"
import { NewNote } from "./NewNote"
import { NoteEditor } from "./NoteEditor"
import { NOTE } from "./note"
import { isBookOn, isRecordOn, isScreenOn, type ScreenOn } from "./note-on"
import { isNewNote, NOTE_STAND, type NoteStandState } from "./note-stand"
import { newNoteAnchors } from "./send"

export function NoteStand() {
  const stand = usePluginState(kit, NOTE_STAND)
  if (stand === NO_STATE) return null
  const on = stand.on
  if (isScreenOn(on)) return <ScreenStand stand={stand} on={on} />
  if (isBookOn(on)) return <BookStand stand={stand} on={on} />
  return isRecordOn(on) ? <RecordStand stand={stand} on={on} /> : <PageStand stand={stand} page={on.page} />
}

// 描いている所が、スクリーンの中でスタンドを出す所か（ステージなら、そのスクリーンのカレントのステージだけ）
function useStandsHere(): boolean {
  return useStageHere((stage, s) => stage === null || s.window.screens.some(sc => currentStageOf(sc) === stage.id))
}

// ページ page の伝言のスタンド
function PageStand({ stand, page: on }: { stand: NoteStandState; page: string }) {
  const page = usePage()
  const notes = useAnnotationsOf(NOTE.id)
  const current = useStandsHere()
  const here = page !== NO_PAGE && page.id === on && current
  const note = notes.find(n => n.id === stand.note)
  const anchors = isNewNote(stand) && here ? newNoteAnchors(stand, page) : GONE
  useGone(here && (isNewNote(stand) ? anchors === GONE : !note))
  if (!here) return null
  if (isNewNote(stand)) return anchors === GONE ? null : <NewNote stand={stand} page={page} anchors={anchors} />
  return note ? <NoteEditor stand={stand} note={note} page={page} /> : null
}

// レコード on の伝言のスタンド
function RecordStand({ stand, on }: { stand: NoteStandState; on: RecordOn }) {
  const notes = useRecordAnnotationsOf(on.subject, on.record, NOTE.id)
  const current = useStandsHere()
  const anchored = useRecordsHere().some(r => r.subject === on.subject && r.id === on.record)
  const here = anchored && current
  const note = notes.find(n => n.id === stand.note)
  useGone(here && !isNewNote(stand) && !note)
  if (!here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={NO_PAGE} anchors={stand.anchors} />
  return note ? <NoteEditor stand={stand} note={note} page={NO_PAGE} /> : null
}

// ブックかブックの外のバインダ on の伝言のスタンド（それを名指したアンカーを描いている所だけ）
function BookStand({ stand, on }: { stand: NoteStandState; on: BookOn }) {
  const notes = useBookAnnotationsOf(on.book, NOTE.id)
  const current = useStandsHere()
  const here = useAnchoredBooks().includes(on.book) && current
  const note = notes.find(n => n.id === stand.note)
  useGone(here && !isNewNote(stand) && !note)
  if (!here) return null
  if (isNewNote(stand)) return <NewNote stand={stand} page={NO_PAGE} anchors={stand.anchors} />
  return note ? <NoteEditor stand={stand} note={note} page={NO_PAGE} /> : null
}

// 画面 on の伝言のスタンド（新しく書く伝言だけ。付けた伝言は、画面レコードのレコードの伝言として開く）
// （画面を名乗る区画を描いている所だけ。同じ画面をいくつもの所で描けば、カレントの所に）
function ScreenStand({ stand, on }: { stand: NoteStandState; on: ScreenOn }) {
  const current = useStandsHere()
  const key = aboutKey(on.screen)
  const drawn = useHeldRegions().some(r => r.screen !== undefined && aboutKey(r.screen.about) === key)
  if (!current || !drawn || !isNewNote(stand)) return null
  return <NewNote stand={stand} page={NO_PAGE} anchors={stand.anchors} />
}

// 開いていた付けた伝言か、新しく書く伝言の付ける先が無くなったら（gone）、書きかけごと黙って閉じる
function useGone(gone: boolean) {
  const reset = useResetPluginState(kit, NOTE_STAND)
  useEffect(() => {
    if (gone) reset()
  }, [gone, reset])
}
