// 書庫のフォルダの直下のエントリ

import { type AnyEntryRef, type Folders, libraryReferencesOf } from "../../../core/folders"

const NO_ENTRIES: readonly AnyEntryRef[] = []

// フォルダ folder（書庫ホーム・ゴミ箱・フォルダ・ブック・バインダ）の直下のエントリ（並びの順。フォルダが無ければ空）
export const entriesIn = (folders: Folders, folder: string): readonly AnyEntryRef[] => {
  const f = folders[folder]
  return f ? libraryReferencesOf(f) : NO_ENTRIES
}
