// プロジェクトのインポートで、元のレコードのフィールドを直したときに、フォローステップの onImport を応じさせる所（ブックの名前を直す事だけを返す）
import type { CoreCatalog } from "../core-catalog"
import type { BackyardRetitle, FollowedChange } from "../def/follow-step"
import { type RecordSource, readsFrom } from "../record-source"

// 機能台帳 catalog の、元のレコードの変わり change（ファイルの値から直した値へ）を見る onImport を持つフォローステップに応じさせ、
// ブックの名前を直す事を集める（source はインポートで書いたあとの読み口）。書かないバックヤードか空の名前を返したら、その訳
export function importRetitles(
  catalog: CoreCatalog,
  source: RecordSource,
  change: FollowedChange,
): readonly BackyardRetitle[] | { refused: string } {
  const out: BackyardRetitle[] = []
  for (const { plugin, step, watched } of catalog.followSteps) {
    if (!step.onImport || !watched.includes(change.subject)) continue
    const read = readsFrom(catalog, source, step.reads?.(change, catalog) ?? [])
    for (const b of step.onImport(change, { catalog, records: read.records, keys: read.keys, record: read.record })) {
      if (!(step.backyards ?? []).includes(b.backyard))
        return { refused: `the follow step of ${plugin} renames a book in ${b.backyard}, which it does not write in` }
      if (b.title === "") return { refused: `the follow step of ${plugin} names a book with an empty name` }
      out.push(b)
    }
  }
  return out
}
