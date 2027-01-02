// AI に見せる、シーケンス図の描いた結果（read_page に添える。base の aiTruncated・aiBrokenWords・aiColors）: … で切れた名前と、語の途中で折り返した所と、描いた色。
// 名前の箱の大きさは変えられないので、直すアクションは添えない（ほかの字は切らずに折り返す）
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import {
  type AiBrokenWord,
  type AiColors,
  type AiTruncated,
  brokenWordsOf,
  growOf,
  ownedPiece,
  pageContext,
  presentationAiColors,
} from "../../base"
import { kit } from "./kit"
import { laidPage } from "./layout"
import { headPaint, picturePaint } from "./paint"

const laidOf = (catalog: CoreCatalog, page: ItemPage) =>
  laidPage(catalog, page, { setting: pageContext(catalog, page).setting, grow: growOf(catalog, page) })

// 名前の箱の行の上限を超えて、… で切れた名前
export const sequenceAiTruncated = (catalog: CoreCatalog, page: ItemPage): AiTruncated[] =>
  (laidOf(catalog, page)?.heads ?? []).flatMap(h =>
    h.truncated ? [{ id: h.id, parts: [ownedPiece(h.id, "caption")] }] : [],
  )

export function sequenceAiBrokenWords(catalog: CoreCatalog, page: ItemPage): AiBrokenWord[] {
  const laid = laidOf(catalog, page)
  if (!laid) return []
  return [...laid.heads, ...laid.arrows, ...laid.remarks, ...laid.blocks.flatMap(b => b.sections)].flatMap(x =>
    brokenWordsOf(x.id, [{ part: ownedPiece(x.id, "caption"), lines: x.lines }]),
  )
}

// 物の種類ごとの描く色（SequenceView.module.css と同じ）
const KINDS = {
  lifeline: { fill: "var(--sequence-name-fill)", text: "var(--sequence-name-text)", line: "var(--sequence-line)" },
  // 箱の代わりに絵を描くライフライン（名前は紙の上）。サービスアイコンの絵の色は決まっているので、名前だけ
  shape: { fill: "var(--art-fill)", text: "var(--sequence-text)", line: "var(--art-line)" },
  "service-icon": { text: "var(--sequence-text)" },
  arrow: { text: "var(--sequence-text)", line: "var(--sequence-arrow)" },
  block: { text: "var(--sequence-text)", line: "var(--sequence-line)" },
  remark: { fill: "var(--sequence-remark-fill)", text: "var(--sequence-remark-text)" },
}

export function sequenceAiColors(catalog: CoreCatalog, page: ItemPage, setting: (id: string) => unknown): AiColors {
  const laid = laidOf(catalog, page)
  const painted = laid
    ? [
        ...laid.heads.map(h => {
          if (!h.picture) return { id: h.id, kind: "lifeline", own: headPaint(h.color) ?? {} }
          return "shape" in h.picture.of
            ? { id: h.id, kind: "shape", own: picturePaint(catalog, h.picture.of.shape, h.color) }
            : { id: h.id, kind: "service-icon", own: {} }
        }),
        ...laid.arrows.map(a => ({ id: a.id, kind: "arrow", own: {} })),
        ...laid.blocks.map(b => ({ id: b.id, kind: "block", own: {} })),
        ...laid.remarks.map(r => ({ id: r.id, kind: "remark", own: {} })),
      ]
    : []
  const used = new Set(painted.map(p => p.kind))
  const kinds = Object.fromEntries(Object.entries(KINDS).filter(([k]) => used.has(k)))
  return presentationAiColors(catalog, page, setting, kit.id, kinds, painted)
}
