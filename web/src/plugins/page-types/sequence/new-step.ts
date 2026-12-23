// シーケンスステップを足すときに受ける形（id の無い入れ子）と、id を振る所。作るとき（page-add）だけは、まだ id の無いライフラインを key で指す
import { z } from "zod"
import {
  type Alt,
  ARROW_KINDS,
  type ArrowKind,
  BLOCK_KINDS,
  type BlockKind,
  captionText,
  type Section,
  type Step,
} from "./steps"

interface NewSection {
  caption?: string
  steps?: NewStep[]
}
export type NewStep =
  | { kind: ArrowKind; from: string; to: string; caption?: string }
  | { [K in BlockKind]: { kind: K; caption?: string; steps?: NewStep[] } }[BlockKind]
  | { kind: "alt"; sections: NewSection[] }
  | { kind: "remark"; from: string; to?: string; caption: string }

const LIFELINE = z.string().min(1)
const NewSectionSchema: z.ZodType<NewSection> = z.strictObject({
  caption: captionText().optional(),
  get steps() {
    return z.array(NewStepSchema).optional()
  },
})
export const NewStepSchema: z.ZodType<NewStep> = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum(ARROW_KINDS),
    from: LIFELINE,
    to: LIFELINE.describe("The same as from for an arrow to itself."),
    caption: captionText().optional(),
  }),
  z.strictObject({
    kind: z.enum(BLOCK_KINDS),
    caption: captionText().optional().describe("How often (loop) or on what condition (opt)."),
    get steps() {
      return z.array(NewStepSchema).optional()
    },
  }),
  z.strictObject({
    kind: z.literal("alt"),
    sections: z.array(NewSectionSchema).min(2).describe("One for each condition (its caption), top to bottom."),
  }),
  z.strictObject({
    kind: z.literal("remark"),
    from: LIFELINE,
    to: LIFELINE.optional().describe("The other end when it spans lifelines."),
    caption: captionText(),
  }),
])

// 振った id（受けたシーケンスステップと同じ入れ子）
export interface GivenStep {
  id: string
  steps?: GivenStep[]
  sections?: { id: string; steps?: GivenStep[] }[]
}

// 受けたシーケンスステップに、上から順に id を振る。lifeline は、受けた from・to をライフラインの id にする
export function giveStepIds(
  steps: readonly NewStep[],
  makeId: () => string,
  lifeline: (given: string) => string = id => id,
): { steps: Step[]; ids: GivenStep[] } {
  const inside = (given: readonly NewStep[] | undefined) => giveStepIds(given ?? [], makeId, lifeline)
  const out = steps.map((s): { step: Step; ids: GivenStep } => {
    const id = makeId()
    switch (s.kind) {
      case "call":
      case "reply":
        return {
          step: { kind: s.kind, id, from: lifeline(s.from), to: lifeline(s.to), caption: s.caption ?? "" },
          ids: { id },
        }
      case "remark":
        return {
          step: {
            kind: "remark",
            id,
            from: lifeline(s.from),
            ...(s.to === undefined ? {} : { to: lifeline(s.to) }),
            caption: s.caption,
          },
          ids: { id },
        }
      case "alt": {
        const sections = s.sections.map((x): { section: Section; ids: { id: string; steps?: GivenStep[] } } => {
          const own = makeId()
          const kids = inside(x.steps)
          return {
            section: { id: own, caption: x.caption ?? "", steps: kids.steps },
            ids: { id: own, ...(kids.ids.length > 0 ? { steps: kids.ids } : {}) },
          }
        })
        const step: Alt = { kind: "alt", id, sections: sections.map(x => x.section) }
        return { step, ids: { id, sections: sections.map(x => x.ids) } }
      }
      default: {
        const kids = inside(s.steps)
        return {
          step: { kind: s.kind, id, caption: s.caption ?? "", steps: kids.steps },
          ids: { id, ...(kids.ids.length > 0 ? { steps: kids.ids } : {}) },
        }
      }
    }
  })
  return { steps: out.map(o => o.step), ids: out.map(o => o.ids) }
}

// 受けたシーケンスステップの from・to（どの深さも）
export const lifelinesNamed = (steps: readonly NewStep[]): string[] =>
  steps.flatMap(s => {
    if (s.kind === "alt") return s.sections.flatMap(x => lifelinesNamed(x.steps ?? []))
    if (s.kind === "loop" || s.kind === "opt") return lifelinesNamed(s.steps ?? [])
    return s.to === undefined ? [s.from] : [s.from, s.to]
  })
