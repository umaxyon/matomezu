// アノテーション: ページの中の物に結び付き、ページのデータとは別に残る物（種類は core/def/annotation.ts）。ページごとに並びで持つ。
// 結び付く物は、そのページの中の id を持つ物か、ページのタイプが名乗ったフィールドのスパン（core/text-span.ts）。ページそのものは含まず、ほかのページの物には結び付かない
// （鳥レンジはレコードのアノテーションだけ: core/record-annotation.ts）。
// 結び付く物が全部無くなったアノテーションは残らない（スパンは、フィールドの文字列が変わると写し、字が全部消えたら無くなる）。
// 種類の期限（expiresAt）の過ぎたアノテーションも残らない（消すのは常駐で、画面はそれまで出さない）
import { z } from "zod"
import { briefLine } from "./brief"
import { type CoreCatalog, ofDisabledPlugin, pageType } from "./core-catalog"
import { idsIn } from "./ids"
import { recipientOf } from "./mediator"
import { splitId } from "./names"
import type { ItemPage } from "./placed"
import { type Settings, userSetting } from "./settings"
import { followSpan, GONE, spanFits, type TextSpan, TextSpanSchema, textChanges } from "./text-span"
import { type Warning, warning } from "./warnings"

// 鳥レンジ表示対象が無いときの値（何も見せていない画面）
export const NO_CONTENT = "none"

// 鳥レンジ表示対象の種類のうち、レコードでない物の言葉（レコードは、その対象の定義の id）。データに残り AI にも見えるので変えない。
// folder は役が folder の物とシステムフォルダ（書庫ホーム・ゴミ箱など）。item はページの中の物（アイテム・節・ディレクトリの行）で、id はページの中でしか重ならないので、ページの id も持つ。message は承認待ちの AI 間メッセージ（レコードでない）。
// pageType と example は、サンプルで見ているページのタイプと作例（id はどちらも定義の id）
export const SHOWN_KINDS = {
  book: "book",
  page: "page",
  binder: "binder",
  folder: "folder",
  item: "item",
  pageType: "page-type",
  example: "example",
  message: "message", // 承認待ちの AI 間メッセージ。残っている鳥レンジを読むためで、答える画面は無い（AI に届いた事を知らせない）
} as const

// 鳥レンジ表示対象: 画面が見せている物の種類と id（item ならページの id page も）
export const ShownSchema = z
  .strictObject({ kind: z.string().min(1), id: z.string().min(1), page: z.string().min(1).optional() })
  .refine(s => (s.kind === SHOWN_KINDS.item) === (s.page !== undefined))
export type Shown = z.output<typeof ShownSchema>

// 割合を足したときの丸めの誤差に許す幅
const RATIO_SLACK = 1e-9

// 割合（0〜1）
const RatioSchema = z.number().min(0).max(1)

// 鳥レンジ: 画面区画の中を鳥ツールで囲んだ所。regions は画面区画の名前の並び（外から内）、x・y・w・h は一番内の画面区画の中の割合（左上と大きさ）、
// content は囲んだときにその画面が見せていた鳥レンジ表示対象（何も見せていない画面は NO_CONTENT）。結び付けられるのは、対象の定義が annotations.ranges で受けたレコードだけ（ページには付かない）
export const BirdRangeSchema = z
  .strictObject({
    regions: z.tuple([z.string().min(1)], z.string().min(1)),
    x: RatioSchema,
    y: RatioSchema,
    w: RatioSchema,
    h: RatioSchema,
    content: z.union([ShownSchema, z.literal(NO_CONTENT)]),
  })
  .refine(r => r.x + r.w <= 1 + RATIO_SLACK && r.y + r.h <= 1 + RATIO_SLACK)
export type BirdRange = z.output<typeof BirdRangeSchema>

// 結び付く物 1 つ: ページの中の物の id か、スパンか、鳥レンジ
export const AnchorSchema = z.union([z.string().min(1), TextSpanSchema, BirdRangeSchema])
export type Anchor = z.output<typeof AnchorSchema>

const AnnotationSchema = z.object({
  id: z.string().min(1),
  annotation: z.string().min(1), // 種類の id
  anchors: z.tuple([AnchorSchema], AnchorSchema), // 結び付く物（1 つ以上）
  props: z.unknown(), // 種類ごとの形（種類の props で確かめる）
})
export type Annotation = z.output<typeof AnnotationSchema>

// 結び付く物の並び（1 つ以上）
export type Anchors = Annotation["anchors"]

// 結び付く物 anchor が、ページの中の物の id か
export const isIdAnchor = (anchor: Anchor): anchor is string => typeof anchor === "string"

// 結び付く物 anchor が、鳥レンジか
export const isRangeAnchor = (anchor: Anchor): anchor is BirdRange => typeof anchor === "object" && "regions" in anchor

// 結び付く物 anchor が、スパンか
export const isSpanAnchor = (anchor: Anchor): anchor is TextSpan => typeof anchor === "object" && "field" in anchor

// 結び付く物が 1 つも無いときの値
export const NO_ANCHORS = "none"

// 並び ids を、結び付く物の並びにする（1 つも無ければ NO_ANCHORS）
export function anchorsOf(ids: readonly Anchor[]): Anchors | typeof NO_ANCHORS {
  const [first, ...rest] = ids
  return first === undefined ? NO_ANCHORS : [first, ...rest]
}

// アクションの対象 annotations が受けて返すもの: ページ（読むだけで、アクションは変えない）と、そのアノテーションの並び
export interface PageAnnotations {
  page: ItemPage
  annotations: readonly Annotation[]
}

// アクションの対象 annotations が、レコードのアノテーションに行うときに受けて返すもの: レコードの種類と id（アクションは変えない）と、そのアノテーションの並び
export interface RecordAnnotations {
  record: { subject: string; id: string }
  annotations: readonly Annotation[]
}

// アクションの対象 annotations が、ブックのアノテーションに行うときに受けて返すもの: ブックか、ブックの外のバインダの id（アクションは変えない）と、そのアノテーションの並び
export interface BookAnnotations {
  book: { id: string }
  annotations: readonly Annotation[]
}

// アクションの対象 annotations が受けて返すもの: ページか、レコードか、ブックのアノテーション（宛先 on が page か、record と subject か、book か）
export type AnnotationsOn = PageAnnotations | RecordAnnotations | BookAnnotations

// ページごとのアノテーション（ページの id → 並び。1 つも無いページは持たなくてよい）
export type Annotations = Readonly<Record<string, readonly Annotation[]>>

// 残しておいたアノテーションの並び（外から来る値。並びでなければ無いものとし、中の 1 つずつは確かめずに持つ。確かめるのは checkAnnotations）
export const restoreAnnotations = (saved: unknown): readonly Annotation[] =>
  Array.isArray(saved) ? (saved as Annotation[]) : []

// ページの中の、結び付けられる物の id
export function anchorIds({ id: _page, ...content }: ItemPage): ReadonlySet<string> {
  return new Set(idsIn(content))
}

// ページのフィールド field の文字列（文字列でなければ空）
export const textField = (page: ItemPage, field: string): string => {
  const v = (page as unknown as Record<string, unknown>)[field]
  return typeof v === "string" ? v : ""
}

// prune で、外した結び付く物（id の結び付く物と見分けるため、文字列にしない）
const DROPPED: unique symbol = Symbol("dropped")

// ページが before から page に変わったとき: page に無い物の id を結び付く物から外し、スパンはフィールドの文字列の違いで写して、字が全部消えた物を外し、
// 結び付く物が全部無くなったアノテーションを消す（変わらなければ同じ並び）
export function prune(annotations: readonly Annotation[], before: ItemPage, page: ItemPage): readonly Annotation[] {
  if (annotations.length === 0) return annotations
  const ids = anchorIds(page)
  const changes = new Map<string, ReturnType<typeof textChanges>>()
  const changesOf = (field: string) => {
    const known = changes.get(field)
    if (known) return known
    const c = textChanges(textField(before, field), textField(page, field))
    changes.set(field, c)
    return c
  }
  const follow = (anchor: Anchor): Anchor | typeof DROPPED => {
    if (isIdAnchor(anchor)) return ids.has(anchor) ? anchor : DROPPED
    // 鳥レンジはページに付かない（付いていれば外す）
    if (!isSpanAnchor(anchor)) return DROPPED
    const span = followSpan(anchor, changesOf(anchor.field))
    return span === GONE ? DROPPED : span
  }
  let changed = false
  const next = annotations.flatMap(a => {
    if (!Array.isArray(a.anchors)) return [a]
    const moved = a.anchors.map(follow)
    if (moved.every((m, i) => m === a.anchors[i])) return [a]
    changed = true
    const anchors = anchorsOf(moved.filter((m): m is Anchor => m !== DROPPED))
    return anchors !== NO_ANCHORS ? [{ ...a, anchors }] : []
  })
  return changed ? next : annotations
}

// タイプ type のページで、フィールド field にスパンを付けられるか（タイプが annotations.texts で名乗る）
const spanAllowed = (catalog: CoreCatalog, type: string, field: string): boolean =>
  pageType(catalog, type).annotations?.texts?.includes(field) ?? false

// 結び付く物 anchor が、ページ page（ids はその中の物の id）の中に在るか
function anchorFits(catalog: CoreCatalog, page: ItemPage, ids: ReadonlySet<string>, anchor: Anchor): boolean {
  if (isIdAnchor(anchor)) return ids.has(anchor)
  if (!isSpanAnchor(anchor)) return false
  return spanAllowed(catalog, page.type, anchor.field) && spanFits(anchor, textField(page, anchor.field))
}

// タイプ type のページで、種類 id のアノテーションを使えるか（種類が機能台帳にあり、タイプが外していない）
const annotationAllowed = (catalog: CoreCatalog, type: string, id: string): boolean =>
  catalog.annotations.has(id) && !(pageType(catalog, type).annotations?.without?.includes(id as never) ?? false)

// 1 つのアノテーションが決まりを守っているか: 形が合い、種類の形に合い、結び付く物がどれもページ page の中（ids はその中の物の id。スパンは、タイプが名乗ったフィールドの、
// 空でない所で、サロゲートペアの途中で切れていない）にあり、そのページのタイプが種類を使える
export function fits(catalog: CoreCatalog, page: ItemPage, ids: ReadonlySet<string>, a: Annotation): boolean {
  if (!shapeFits(catalog, a)) return false
  return annotationAllowed(catalog, page.type, a.annotation) && a.anchors.every(x => anchorFits(catalog, page, ids, x))
}

// アノテーション a が形に合い、種類が機能台帳にあって、種類の形（props）に合うか
export function shapeFits(catalog: CoreCatalog, a: Annotation): boolean {
  if (!AnnotationSchema.safeParse(a).success) return false
  return catalog.annotations.get(a.annotation)?.props.safeParse(a.props).success ?? false
}

// アクションが返した並び after が決まりを守っているか: id が重ならず、前の並び before から足した・変えた物はどれも決まりを守る。
// 前からあって変えていない物は見ない（プラグインが外れて効かなくなった物があっても、ほかは変えられる）
export function annotationsSettle(
  catalog: CoreCatalog,
  page: ItemPage,
  before: readonly Annotation[],
  after: readonly Annotation[],
): boolean {
  if (new Set(after.map(a => a.id)).size !== after.length) return false
  const kept = new Set(before)
  const ids = anchorIds(page)
  return after.every(a => kept.has(a) || fits(catalog, page, ids, a))
}

// 残しておいたページ page（ブックの中でも外でも）のアノテーションを確かめる: 種類が機能台帳に無い物（W018。無効のプラグインの種類は除く）・形が合わない物（W019）を warning にする（データには手を付けない）
export function checkAnnotations(catalog: CoreCatalog, page: ItemPage, annotations: readonly Annotation[]): Warning[] {
  const ids = anchorIds(page)
  return annotations.flatMap(a => {
    const id = typeof a?.id === "string" ? a.id : ""
    const kind = typeof a?.annotation === "string" ? a.annotation : ""
    const params = { page: page.id, id, annotation: kind }
    const plugin = splitId(kind).owner ?? ""
    if (!catalog.annotations.has(kind)) return ofDisabledPlugin(catalog, kind) ? [] : [warning("W018", plugin, params)]
    return fits(catalog, page, ids, a) ? [] : [warning("W019", plugin, params)]
  })
}

// AI に見せるアノテーション: 付いているページと、AI の応えを待っているか（種類の awaits）と、送り先のワークルームの id（種類の recipient。どの AI にもなら無い）を添え、
// スパンの結び付く物には、その字（quote。位置だけでは何の字か分からない）を添える
export interface AiAnnotation extends Annotation {
  anchors: [AiAnchor, ...AiAnchor[]]
  page: string
  awaits: boolean
  workroom?: string
}

export function annotationsForAi(
  catalog: CoreCatalog,
  page: ItemPage,
  annotations: readonly Annotation[],
): AiAnnotation[] {
  const ids = anchorIds(page)
  return annotations.map(a => {
    const def = catalog.annotations.get(a.annotation)
    const fit = fits(catalog, page, ids, a)
    const awaits = def?.awaits !== undefined && fit && def.awaits(a.props)
    const workroom = fit ? recipientOf(catalog, a) : undefined
    // 読み戻した形の合わない物（結び付く物が空など）も、並びの形のまま見せる
    const anchors = a.anchors.map(x => quoted(page, x)) as AiAnnotation["anchors"]
    return { ...a, anchors, page: page.id, awaits, ...(workroom !== undefined ? { workroom } : {}) }
  })
}

// AI に見せる結び付く物: id か、その字 quote を添えたスパン（ページに付いた鳥レンジは決まりを守らない物で、そのまま見せる）
type AiAnchor = string | (TextSpan & { quote: string }) | BirdRange

// AI に見せる結び付く物 anchor（スパンなら、ページ page のその字を quote に添える）
function quoted(page: ItemPage, anchor: Anchor): AiAnchor {
  if (isIdAnchor(anchor) || !isSpanAnchor(anchor)) return anchor
  // 読み戻した形の合わない物は、そのまま見せる
  if (!TextSpanSchema.safeParse(anchor).success) return anchor as unknown as AiAnchor
  return { ...anchor, quote: textField(page, anchor.field).slice(anchor.start, anchor.end) }
}

// AI に知らせる 1 行の長さの上限（字。コードポイントで数える）
export const BRIEF_LIMIT = 40

// 待っている物を AI に知らせる 1 行（種類の aiBrief）: アノテーションの id → 1 行。改行と続く空白は 1 つの空白にし、上限を超えたら切って「…」と全体の字数を添える。
// 種類が aiBrief を持たない物・形が合わない物（props を種類に渡さない）・空の物は入れない
export function annotationBriefs(
  catalog: CoreCatalog,
  page: ItemPage,
  annotations: readonly Annotation[],
): Record<string, string> {
  const ids = anchorIds(page)
  const out: Record<string, string> = {}
  for (const a of annotations) {
    const def = catalog.annotations.get(a.annotation)
    if (def?.aiBrief === undefined || !fits(catalog, page, ids, a)) continue
    const line = briefLine(def.aiBrief(a.props), BRIEF_LIMIT)
    if (line !== "") out[a.id] = line
  }
  return out
}

// ページごとのアノテーション all に、変わったページの並び changed（performIn の annotations）を入れる。空の並びのページは持たない
export function withAnnotations(all: Annotations, changed: Annotations | undefined): Annotations {
  if (!changed) return all
  const next: Record<string, readonly Annotation[]> = { ...all }
  for (const [page, list] of Object.entries(changed)) {
    if (list.length > 0) next[page] = list
    else delete next[page]
  }
  return next
}

// 残しておいたページごとのアノテーション（外から来る値。ページの id → 並び）
export const restoreAllAnnotations = (saved: unknown): Annotations =>
  typeof saved === "object" && saved !== null && !Array.isArray(saved)
    ? Object.fromEntries(
        Object.entries(saved).flatMap(([page, list]) => {
          const restored = restoreAnnotations(list)
          return restored.length > 0 ? [[page, restored]] : []
        }),
      )
    : {}

// 期限の過ぎていないアノテーション: 種類の期限（expiresAt）が時点 now より前の物を除く（kept の id の物は除かない。利用者が直している物など）。
// 除く物が無ければ同じ並び。時点は ISO の時刻の文字列で比べる
// resting のプラグインの種類の物も除かない（期限の計算が終わらず、常駐がしばらく計算しない物）
export function unexpired(
  catalog: CoreCatalog,
  annotations: readonly Annotation[],
  settings: Settings,
  now: string,
  kept: ReadonlySet<string> = new Set(),
  resting: ReadonlySet<string> = new Set(),
): readonly Annotation[] {
  const setting = (id: string) => userSetting(catalog, settings, id)
  const live = annotations.filter(a => {
    if (kept.has(a.id) || resting.has(splitId(a.annotation).owner ?? "")) return true
    const def = catalog.annotations.get(a.annotation)
    const parsed = def?.expiresAt ? def.props.safeParse(a.props) : undefined
    const at = parsed?.success ? def?.expiresAt?.(parsed.data, setting) : null
    return !at || at > now
  })
  return live.length === annotations.length ? annotations : live
}

// 利用者トリガートークのときに行うアクション（アクションの定義が runsWhenUserTalks で名乗る、アノテーションが対象の物）の id
export const talkActions = (catalog: CoreCatalog): string[] =>
  [...catalog.actions.values()].filter(a => a.runsWhenUserTalks && a.target === "annotations").map(a => a.id)
