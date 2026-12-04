// ビューとダイアログが読む、ノートのページの行と上限
import { useMemo } from "react"
import { useRecordReader, useUserSetting } from "../../../../plugin-api/ui"
import { linesOfPage, NOTE_LINE, type NoteLine } from "../line"
import type { NoteKind } from "../note"
import { LIMIT_SETTINGS, limitOf } from "../settings"

const READS = [NOTE_LINE.id]

// ページ page の行（新しい順）
export function useNoteLines(page: string): readonly NoteLine[] {
  const read = useRecordReader(READS)
  return useMemo(() => linesOfPage(read, page), [read, page])
}

// 区分 kind のノートの字数の上限（利用者の設定）
export const useNoteLimit = (kind: NoteKind): number => limitOf(kind, useUserSetting(LIMIT_SETTINGS[kind]))
