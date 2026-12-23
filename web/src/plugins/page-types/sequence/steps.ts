// シーケンス図のデータ: ページのフィールド lifelines（ライフライン。左から順）と steps（シーケンスステップ。上から順）。位置は持たず、並びから決める（layout.ts）。
// シーケンスステップは、呼び出し call・返事 reply（from から to への矢印。同じなら自分へ）・くり返し loop・条件 opt・分岐 alt（中にシーケンスステップを持つ囲み。
// 分岐は区切り sections を 2 つ以上）・補足 remark（from のライフラインの上か、to までまたがる）。処理バーはデータに持たない（activation.ts が並びから決める）。
// どれも id を持ち、id は呼び出す側が書かず、アクションが振る（足すときに受ける形は new-step.ts）
import { z } from "zod"
import { NO_PAGE } from "../../../plugin-api"
import { ColorSchema, enumRef, richText } from "../../base"
import { LIFELINE_ICON_ID } from "./lifeline-icon"
import { PictureSchema } from "./picture"

export const nameText = () =>
  richText(
    "Name, drawn in bold: it wraps, and is cut with … after 3 lines of about 10 full-width (20 half-width) characters.",
    "rich",
  )
export const captionText = () => richText("Caption, drawn in normal weight.", "rich")

const ID = z.string().min(1)

export const LifelineSchema = z.strictObject({
  id: ID,
  caption: nameText(),
  icon: enumRef(LIFELINE_ICON_ID).optional(), // 絵（列挙 lifeline-icon の値の id。機能台帳に無い値も残し、絵なしで描く）
  color: ColorSchema.optional(),
  picture: PictureSchema.optional(), // 上に絵、下に名前の形で描く絵（無ければ箱。在る間は icon を描かず、サービスアイコンなら color も使わない）
})
export type Lifeline = z.infer<typeof LifelineSchema>

export const ARROW_KINDS = ["call", "reply"] as const
export type ArrowKind = (typeof ARROW_KINDS)[number]
export const BLOCK_KINDS = ["loop", "opt"] as const
export type BlockKind = (typeof BLOCK_KINDS)[number]

export interface Arrow {
  kind: ArrowKind
  id: string
  from: string
  to: string
  caption: string
}
interface Remark {
  kind: "remark"
  id: string
  from: string
  to?: string
  caption: string
}
export type Block = { [K in BlockKind]: { kind: K; id: string; caption: string; steps: Step[] } }[BlockKind]
export interface Section {
  id: string
  caption: string
  steps: Step[]
}
export interface Alt {
  kind: "alt"
  id: string
  sections: Section[]
}
export type Step = Arrow | Remark | Block | Alt

const arrow = <K extends ArrowKind>(kind: K) =>
  z.strictObject({ kind: z.literal(kind), id: ID, from: ID, to: ID, caption: captionText() })
const block = <K extends BlockKind>(kind: K) =>
  z.strictObject({
    kind: z.literal(kind),
    id: ID,
    caption: captionText(),
    get steps() {
      return z.array(StepSchema)
    },
  })
const SectionSchema: z.ZodType<Section> = z.strictObject({
  id: ID,
  caption: captionText(),
  get steps() {
    return z.array(StepSchema)
  },
})

export const StepSchema: z.ZodType<Step> = z.discriminatedUnion("kind", [
  arrow("call"),
  arrow("reply"),
  block("loop"),
  block("opt"),
  z.strictObject({ kind: z.literal("alt"), id: ID, sections: z.array(SectionSchema).min(2) }),
  z.strictObject({ kind: z.literal("remark"), id: ID, from: ID, to: ID.optional(), caption: captionText() }),
])

// シーケンス図の中身
export interface Sequence {
  lifelines: Lifeline[]
  steps: Step[]
}
const SequenceSchema = z.object({ lifelines: z.array(LifelineSchema).min(1), steps: z.array(StepSchema) })

// ページ page の中身（ページが無い〈NO_PAGE〉か、形が合わなければ undefined）
export const sequenceOf = (page: object | typeof NO_PAGE | null | undefined): Sequence | undefined =>
  page === NO_PAGE || !page ? undefined : SequenceSchema.safeParse(page).data

export const isArrow = (step: Step): step is Arrow => step.kind === "call" || step.kind === "reply"
export const isBlock = (step: Step): step is Block => step.kind === "loop" || step.kind === "opt"

// 中にシーケンスステップを持つ所（くり返し・条件はそれ自身、分岐は区切りごと）
export function holdersOf(step: Step): { id: string; steps: Step[] }[] {
  if (step.kind === "alt") return step.sections
  return isBlock(step) ? [step] : []
}

// 上から順の、どの深さのシーケンスステップも
export const flatSteps = (steps: readonly Step[]): Step[] =>
  steps.flatMap(s => [s, ...holdersOf(s).flatMap(h => flatSteps(h.steps))])

// シーケンスステップの指すライフラインが、どれも在るか（無ければ、無いライフラインの id）
export function lostLifeline({ lifelines, steps }: Sequence): string | undefined {
  const has = new Set(lifelines.map(l => l.id))
  for (const s of flatSteps(steps))
    if (isArrow(s) || s.kind === "remark")
      for (const id of [s.from, s.to]) if (id !== undefined && !has.has(id)) return id
  return undefined
}
