// AI に見せる、ビューが描く物（read_page・read_book のページの drawn）: ページのデータに無く、ページのブックが在るバックヤードと
// レコードからビューが描く物（リリースノートの行など）を、ページのタイプが定義の aiDrawn で答える（無ければ添えない）
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { backyardEntryOf } from "../../../core/entries"
import { problem } from "../../../core/errors"
import type { BackyardEntry, Folders } from "../../../core/folders"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"

// ビューが描く物を AI に見せる形: 全部（all）・目次（outline。read_page の outline）・id で引く 1 つずつ（items。read_page の item）
export interface AiDrawn {
  all: unknown
  outline: unknown
  items: ReadonlyMap<string, unknown>
}

// 描く物を答えるときに渡すページ: ページの id とタイプと、タイプが足したフィールド（ページの JSON のまま）
export type AiDrawnPage = Readonly<Record<string, unknown>> & { id: string; type: string }

// ページのタイプの定義に書く物: AI 向けの説明（英語。drawn の形と、目次と item の引き方。actions のページのタイプの全文に出す）と、
// バックヤードのエントリ entry のページ page で読むレコードの種類と、読み口 read で時点 now に答える描く物
export interface AiDrawnDef {
  aiDescription: string
  readsOf(catalog: CoreCatalog, entry: BackyardEntry, page: AiDrawnPage): readonly string[]
  drawnOf(catalog: CoreCatalog, entry: BackyardEntry, read: RecordReader, page: AiDrawnPage, now: Date): AiDrawn
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // ビューが描く物を AI に見せる（ページの JSON の drawn に置く）
    aiDrawn?: AiDrawnDef
  }
}

// ページの JSON で、描く物を置く名前
const AI_DRAWN_FIELD = "drawn"

// 描く物を答えない（タイプが aiDrawn を持たない・ページのブックがバックヤードに直に無い）
export const NO_AI_DRAWN = "none"

// ブック book（バックヤードに直に在る物。folders は書庫のフォルダの表）のページ page の、時点 now にビューが描く物（答えなければ NO_AI_DRAWN）。レコードは source から読む
export function aiDrawnOfPage(
  catalog: CoreCatalog,
  source: RecordSource,
  folders: Folders,
  book: string,
  page: AiDrawnPage,
  now: Date,
): AiDrawn | typeof NO_AI_DRAWN {
  const def = catalog.pageTypes.get(page.type)?.aiDrawn
  const entry = def ? backyardEntryOf(folders, book) : undefined
  if (!def || !entry) return NO_AI_DRAWN
  return def.drawnOf(catalog, entry, readerOf(catalog, source, def.readsOf(catalog, entry, page)), page, now)
}

// aiDrawn を書いたタイプは、drawn という名前のフィールドを持たない（ページの JSON の drawn と重なるため）
export const AI_DRAWN_CHECK: CatalogCheckDef = catalog =>
  [...catalog.pageTypes.values()].flatMap(t =>
    t.aiDrawn && t.fields && AI_DRAWN_FIELD in t.fields ? [problem("E090", { id: t.id })] : [],
  )
