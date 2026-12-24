// 郵便添付の札: レターと手紙が持つ、添えた物 1 つの説明（中身は運搬ファイル file。carry.ts）。札は、常駐が中身をまとめたときに組み、画面はこれだけで描く。
// 置けるかは、置くアクションが中身から決め直す（札は、ほかのホストが書いた値）
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { splitId } from "../../../core/names"
import { ASSET_ID } from "../assets/kinds"
import { kit } from "../kit"

const TITLE_MAX = 500
export const TOGETHER_MAX = 500

export const MailAttachmentSchema = z.strictObject({
  file: ASSET_ID, // 運搬ファイルの id（アセットと同じ、中身の sha256）
  kind: z.enum(["page", "binder", "book"]),
  title: z.string().max(TITLE_MAX),
  type: z.string().min(1).optional(), // ページのタイプ（ブックは無い）
  pages: z.number().int().min(0), // 添えた物の中のページの数（一緒に届くページは数えない）
  size: z.number().int().min(0), // 画像も入れた大きさ（バイト）
  images: z.number().int().min(0), // 中身が使う画像の数（一緒に届くページの物も）
  // 一緒に届くページ・バインダのタイプと名前（多すぎる分は載せない。書く人にだけ見せるので、送る 1 通には入れない）
  together: z
    .array(z.strictObject({ type: z.string().min(1), title: z.string().max(TITLE_MAX) }))
    .max(TOGETHER_MAX)
    .optional(),
  togetherCount: z.number().int().min(0).optional(), // 一緒に届く物の数（together に載せきれなかったときだけ）
  // 中身が使う追加プラグインの id → 添えた人の画面での名前（受け手に無いとき、名前で知らせる。画面が足す）
  pluginTitles: z.record(z.string().min(1), z.string().max(TITLE_MAX)).optional(),
  uses: z.record(z.string().min(1), z.number().int().min(1)), // 中身が使う定義（ページのタイプ・アイテム・設定の項目）の id → 書いた版
  attachedAt: z.string(), // 添えた（中身をまとめた）時点
})
export type MailAttachment = z.output<typeof MailAttachmentSchema>

// 札に載せる長さに切った名前
export const cardTitle = (title: string): string => title.slice(0, TITLE_MAX)
// 札に載せる数に切った、一緒に届く物
export const cardTogether = <T>(list: readonly T[]): T[] => list.slice(0, TOGETHER_MAX)

// 送る 1 通に入れる札（1 通の大きさには上限があるので、書く人にだけ見せる一緒に届く物の名前を外す）
export function cardToSend({ together: _, togetherCount: _count, ...card }: MailAttachment): MailAttachment {
  return card
}

// 中身が使う定義 uses の持ち主のプラグイン
export const usedPlugins = (uses: Readonly<Record<string, number>>): readonly string[] =>
  [...new Set(Object.keys(uses).map(id => splitId(id).owner ?? ""))].filter(o => o !== "").sort()

// 中身が使う定義 uses のうち、今の機能台帳では読めない物の、持ち主のプラグインの id: 定義が無い物（missing）と、定義が書いた版より古い物（older）
export function lackingPlugins(
  catalog: CoreCatalog,
  uses: Readonly<Record<string, number>>,
): { missing: readonly string[]; older: readonly string[] } {
  const missing = new Set<string>()
  const older = new Set<string>()
  for (const [id, version] of Object.entries(uses)) {
    const owner = splitId(id).owner ?? ""
    const def = catalog.pageTypes.get(id) ?? catalog.items.get(id)
    if (def ? (def.version ?? 1) < version : false) older.add(owner)
    if (!def && !catalog.settings.has(id)) missing.add(owner)
  }
  return { missing: [...missing].sort(), older: [...older].filter(o => !missing.has(o)).sort() }
}

// 値 value の郵便添付が指す運搬ファイル（レターと手紙の carryFilesOf が使う。無ければ空）
export function attachedFileIn(value: unknown): readonly string[] {
  const file = (value as { attachment?: { file?: unknown } } | null | undefined)?.attachment?.file
  return typeof file === "string" ? [file] : []
}

// 郵便 mail（形を確かめる前）が手紙なら、その郵便添付の運搬ファイル（無ければ空。手紙の種類の id は、定義を読むと輪になるので名前で書く）
export const letterCarryFiles = (mail: unknown): readonly string[] =>
  (mail as { mail?: unknown } | null)?.mail === kit.name("letter")
    ? attachedFileIn((mail as { props?: unknown }).props)
    : []
