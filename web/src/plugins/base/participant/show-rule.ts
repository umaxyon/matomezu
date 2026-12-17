// AI が show でブックやページを利用者の画面に出すのを、プラグインが断る口
import type { CoreCatalog } from "../../../core/core-catalog"
import { splitId } from "../../../core/names"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // ワークルーム workroom の AI の show を断るなら、AI に渡す断りの文（断らなければ undefined）。read は reads の種類だけを読める読み口
    aiShowRule?: {
      reads: readonly SubjectId[]
      refusalFor(workroom: string, read: RecordReader): string | undefined
    }
  }
}

// 読み口 source から、ワークルーム workroom の AI の show を断る最初の答え（断りの文 detail と、答えたプラグイン plugin）
export function showRefusalIn(
  catalog: CoreCatalog,
  source: RecordSource | undefined,
  workroom: string,
): { detail: string; plugin: string } | undefined {
  for (const subject of catalog.subjects.values()) {
    const rule = subject.aiShowRule
    if (!rule) continue
    const detail = rule.refusalFor(workroom, readerOf(catalog, source, rule.reads))
    if (detail !== undefined) return { detail, plugin: splitId(subject.id).owner ?? subject.id }
  }
  return undefined
}
