// シーケンス図の中の、字を持つ物（ライフライン・矢印・囲み・分岐の区切り・補足）を、id で引く・上から順に並べる・字を替える（検索・その場の編集・labelOf が使う）
import { LIFELINE_UPDATE, STEP_UPDATE } from "./actions"
import { putSection, putStep, sectionOf, stepOf } from "./edit"
import { flatSteps, type Sequence } from "./steps"

export interface Texted {
  id: string
  caption: string
}

// 字を持つ物を、ライフラインは左から、シーケンスステップは上から順に（分岐は、字を持つ区切りだけ）
export const textedOf = ({ lifelines, steps }: Sequence): Texted[] => [
  ...lifelines,
  ...flatSteps(steps).flatMap(s => (s.kind === "alt" ? [] : [s])),
  ...flatSteps(steps).flatMap(s => (s.kind === "alt" ? s.sections : [])),
]

export const captionOf = (data: Sequence, id: string): string | undefined =>
  textedOf(data).find(x => x.id === id)?.caption

// 物 id の字を caption に替えた写し（字を持つ物でなければ、そのまま）
export function withCaption(data: Sequence, id: string, caption: string): Sequence {
  if (data.lifelines.some(l => l.id === id))
    return { ...data, lifelines: data.lifelines.map(l => (l.id === id ? { ...l, caption } : l)) }
  const step = stepOf(data.steps, id)
  const section = sectionOf(data.steps, id)
  const steps =
    step && step.kind !== "alt"
      ? putStep(data.steps, { ...step, caption })
      : section && putSection(data.steps, { ...section, caption })
  return steps ? { ...data, steps } : data
}

// 物 id の字を書くアクションと、その引数
export const captionWrite = (data: Sequence, id: string, caption: string) =>
  data.lifelines.some(l => l.id === id)
    ? ({ action: LIFELINE_UPDATE.id, args: { lifeline: id, caption } } as const)
    : ({ action: STEP_UPDATE.id, args: { step: id, caption } } as const)
