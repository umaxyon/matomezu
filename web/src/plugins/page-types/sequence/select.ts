// シーケンス図の選びと、足す所: 選んでいる物が何か・矢印のキーで次に選ぶ物・＋と Tab で足す矢印の入る所と両端・動かした物の落とす所（ビューとコマンドが共に使う）
import { placeOf, sectionOf, stepOf } from "./edit"
import { kit } from "./kit"
import type { SequenceLayout, Slot } from "./layout"
import type { NewStep } from "./new-step"
import { flatSteps, holdersOf, isArrow, type Lifeline, type Section, type Sequence, type Step } from "./steps"

// その場の編集（stage.editing の値）: 在る物の字を書く・足した物の字を続けて書く（足したのと同じ 1 段で元に戻す）・ライフラインの絵と色を選ぶ
export const CAPTION_EDIT = kit.name("caption-edit")
export const ADDED_EDIT = kit.name("added-edit")
export const LOOK_PICK = kit.name("look-pick")

const DROP_OUT = 12 // 端に落とすときの線と箱の間

export type Selected =
  | { kind: "lifeline"; id: string; lifeline: Lifeline; index: number }
  | { kind: "step"; id: string; step: Step }
  | { kind: "section"; id: string; section: Section }

// 選びの id のうち、ページに在る最初の物（無ければ undefined）
export function selectedIn(data: Sequence, selection: readonly string[]): Selected | undefined {
  for (const id of selection) {
    const index = data.lifelines.findIndex(l => l.id === id)
    const lifeline = data.lifelines[index]
    if (lifeline) return { kind: "lifeline", id, lifeline, index }
    const step = stepOf(data.steps, id)
    if (step) return { kind: "step", id, step }
    const section = sectionOf(data.steps, id)
    if (section) return { kind: "section", id, section }
  }
  return undefined
}

// 上から順の、選べる物（分岐は、分岐・区切り・その中の順）
const downward = (steps: readonly Step[]): string[] =>
  steps.flatMap(s => [s.id, ...holdersOf(s).flatMap(h => [...(s.kind === "alt" ? [h.id] : []), ...downward(h.steps)])])

export type Arrow = "up" | "down" | "left" | "right"

// 選んでいる物から to の向きの、次に選ぶ物: 上下はシーケンスステップの順（一番上の上はライフライン）、左右はライフラインの順
export function moveFrom(data: Sequence, from: Selected | undefined, to: Arrow): string | undefined {
  const { lifelines } = data
  const order = downward(data.steps)
  const first = lifelines[0]?.id
  if (!from) return first
  if (from.kind === "lifeline") {
    if (to === "up") return from.id
    if (to === "down") return order[0] ?? from.id
    return (lifelines[from.index + (to === "left" ? -1 : 1)] ?? from.lifeline).id
  }
  if (to === "left" || to === "right") {
    const ends = from.kind === "step" && (isArrow(from.step) || from.step.kind === "remark") ? from.step : undefined
    const at = lifelines.map((l, i) => (l.id === ends?.from || l.id === ends?.to ? i : -1)).filter(i => i >= 0)
    if (at.length === 0) return to === "left" ? first : lifelines.at(-1)?.id
    return lifelines[to === "left" ? Math.min(...at) : Math.max(...at)]?.id
  }
  const i = order.indexOf(from.id) + (to === "up" ? -1 : 1)
  return i < 0 ? first : (order[i] ?? from.id)
}

// 選んでいる物の上（above）か下に足す矢印の、入る所と中身: 選んでいる矢印・補足と同じ両端（無ければ、選んでいるライフラインから隣へ。それも無ければ左の 2 つ）。
// 選んでいるのがライフラインか何も無ければ一番下、分岐の区切りならその中の一番上に足す
export function newArrow(
  data: Sequence,
  selected: Selected | undefined,
  above = false,
): { into?: string; index?: number; steps: [NewStep] } | undefined {
  const { lifelines } = data
  const near = selected?.kind === "lifeline" ? selected.index : 0
  const from = lifelines[near]
  if (!from) return undefined
  const to = lifelines[near + 1] ?? lifelines[near - 1] ?? from
  const step = selected?.kind === "step" ? selected.step : undefined
  const ends =
    step && (isArrow(step) || step.kind === "remark")
      ? { from: step.from, to: step.to ?? step.from }
      : { from: from.id, to: to.id }
  const steps: [NewStep] = [{ kind: "call", ...ends }]
  if (selected?.kind === "section") return { into: selected.id, index: 0, steps }
  const at = step && placeOf(data.steps, step.id)
  return at ? { ...at, index: at.index + (above ? 0 : 1), steps } : { steps }
}

// 選んでいるシーケンスステップ（囲む・消すの相手）
export const selectedSteps = (data: Sequence, selection: readonly string[]): string[] =>
  selection.filter(id => stepOf(data.steps, id) !== undefined)

// 選んでいる selection から、シーケンスステップ to までの、同じ並びの続いた範囲（別の並びなら、to だけ）
export function rangeTo(data: Sequence, selection: readonly string[], to: string): string[] {
  const end = placeOf(data.steps, to)
  const start = selection[0] === undefined ? undefined : placeOf(data.steps, selection[0])
  if (!end || !start || start.into !== end.into) return [to]
  const list = end.into === undefined ? data.steps : listOf(data.steps, end.into)
  const range = list.slice(Math.min(start.index, end.index), Math.max(start.index, end.index) + 1).map(s => s.id)
  return start.index <= end.index ? range : range.reverse()
}
const listOf = (steps: readonly Step[], into: string): readonly Step[] =>
  flatSteps(steps)
    .flatMap(holdersOf)
    .find(h => h.id === into)?.steps ?? []

// 高さ y に一番近い、シーケンスステップを入れられる所（moving を渡せば、動かしている物の中を除く）
export function slotAt(data: Sequence, slots: readonly Slot[], y: number, moving?: string): Slot | undefined {
  const step = moving === undefined ? undefined : stepOf(data.steps, moving)
  const inside = new Set(
    step
      ? flatSteps([step])
          .flatMap(holdersOf)
          .map(h => h.id)
      : [],
  )
  const free = slots.filter(s => s.into === undefined || !inside.has(s.into))
  return free.reduce<Slot | undefined>(
    (best, s) => (best && Math.abs(best.y - y) <= Math.abs(s.y - y) ? best : s),
    undefined,
  )
}

// シーケンスステップ id を slot へ移すアクションの引数（番目は、自分を除いて数える。今の所へ落としたなら undefined）
export function moveArgs(data: Sequence, id: string, slot: Slot): { into?: string; index: number } | undefined {
  const at = placeOf(data.steps, id)
  if (!at) return undefined
  const into = slot.into === undefined ? {} : { into: slot.into }
  if (at.into !== slot.into) return { ...into, index: slot.index }
  if (slot.index === at.index || slot.index === at.index + 1) return undefined
  return { ...into, index: slot.index > at.index ? slot.index - 1 : slot.index }
}

// 横の位置 x に一番近いライフライン
export const lifelineAt = (heads: SequenceLayout["heads"], x: number): string | undefined =>
  heads.reduce<SequenceLayout["heads"][number] | undefined>(
    (best, h) => (best && Math.abs(best.cx - x) <= Math.abs(h.cx - x) ? best : h),
    undefined,
  )?.id

// ライフライン id を横の位置 x へ動かしたときの、自分を除いた番目
export const lifelineIndexAt = (heads: SequenceLayout["heads"], id: string, x: number): number =>
  heads.filter(h => h.id !== id && h.cx < x).length

// ライフライン id を横の位置 x へ動かすとき、落とす所を示す線の横の位置（前後の箱の真ん中。端なら箱の外。ほかの箱が無ければ undefined）
export function lifelineDropX(heads: SequenceLayout["heads"], id: string, x: number): number | undefined {
  const others = heads.filter(h => h.id !== id)
  const index = lifelineIndexAt(heads, id, x)
  const [before, after] = [others[index - 1], others[index]]
  if (before && after) return (before.cx + after.cx) / 2
  return before ? before.x + before.w + DROP_OUT : after && after.x - DROP_OUT
}

// 続いて並ぶ物 ids を消したあとに選ぶ物: 前の物、無ければ後ろの物、それも無ければ入っている囲み
export function afterRemove(data: Sequence, ids: readonly string[]): string | undefined {
  const gone = new Set(ids)
  const place = ids[0] === undefined ? undefined : placeOf(data.steps, ids[0])
  if (!place) return data.lifelines.find(l => !gone.has(l.id))?.id
  const list = place.into === undefined ? data.steps : listOf(data.steps, place.into)
  const before = list
    .slice(0, place.index)
    .filter(s => !gone.has(s.id))
    .at(-1)
  return (before ?? list.find(s => !gone.has(s.id)))?.id ?? place.into
}
