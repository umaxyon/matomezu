// 伝言が読まれた知らせ（ウィジェット note-read-notice。根に置き、何も描かない）: この窓の伝言（ページ・レコード・ブックの物）が、AI に読まれた（readAt が無い物から
// 有る物に変わった）のを見たら、マーキーのトーストで「AI が伝言を読みました」と知らせる。いくつかまとめて読まれても 1 回。読み込んだときから読まれていた物では知らせない

import { useEffect, useMemo, useRef } from "react"
import type { Annotation, Annotations } from "../../../core/annotation"
import type { RecordAnnotationTable } from "../../../core/record-annotation"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { NOTE, type NoteProps } from "./note"

// 伝言を探すアノテーションの並びの全部（ページの・レコードの・ブックの）
export function annotationListsOf(
  annotations: Annotations,
  recordAnnotations: RecordAnnotationTable,
  bookAnnotations: Annotations,
): (readonly Annotation[])[] {
  return [
    ...Object.values(annotations),
    ...Object.values(recordAnnotations).flatMap(bySubject => Object.values(bySubject)),
    ...Object.values(bookAnnotations),
  ]
}

// 並び lists のうち、まだ読まれていない伝言の id
function unreadNotes(lists: readonly (readonly Annotation[])[]): Set<string> {
  const ids = new Set<string>()
  for (const list of lists)
    for (const a of list) if (a.annotation === NOTE.id && (a.props as NoteProps).readAt === undefined) ids.add(a.id)
  return ids
}

// 前に未読だった伝言 before のうち、今 lists で読まれた物があるか
export function newlyRead(before: ReadonlySet<string>, lists: readonly (readonly Annotation[])[]): boolean {
  for (const list of lists)
    for (const a of list)
      if (a.annotation === NOTE.id && before.has(a.id) && (a.props as NoteProps).readAt !== undefined) return true
  return false
}

export function ReadNotice() {
  const annotations = useMatomezuState(s => s.annotations)
  const recordAnnotations = useMatomezuState(s => s.recordAnnotations)
  const bookAnnotations = useMatomezuState(s => s.bookAnnotations)
  const lists = useMemo(
    () => annotationListsOf(annotations, recordAnnotations, bookAnnotations),
    [annotations, recordAnnotations, bookAnnotations],
  )
  const { showToast } = useActions()
  const before = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (before.current && newlyRead(before.current, lists))
      showToast({ kind: "info", form: "marquee", message: kit.message("AI read the note") })
    before.current = unreadNotes(lists)
  }, [lists, showToast])
  return null
}
