// シーケンス図の中身の直し方（データを受けて新しいデータを返す純粋な関数。アクションとビューが使う）。
// シーケンスステップの入る先 into は、くり返し・条件・分岐の区切りの id（無ければ一番外の並び）。できないときは undefined を返す
import {
  type Alt,
  type BlockKind,
  flatSteps,
  holdersOf,
  isArrow,
  type Section,
  type Sequence,
  type Step,
} from "./steps"

// 並び steps の中の、入る先 into の並びを change で替えた写し（into が無ければ undefined）
function withList(
  steps: readonly Step[],
  into: string | undefined,
  change: (list: readonly Step[]) => Step[] | undefined,
): Step[] | undefined {
  if (into === undefined) return change(steps)
  for (const [i, s] of steps.entries()) {
    const next = inStep(s, into, change)
    if (next) return steps.map((x, j) => (j === i ? next : x))
  }
  return undefined
}

function inStep(step: Step, into: string, change: (list: readonly Step[]) => Step[] | undefined): Step | undefined {
  const inside = (h: { id: string; steps: Step[] }) =>
    h.id === into ? change(h.steps) : withList(h.steps, into, change)
  if (step.kind === "alt") {
    for (const [i, h] of step.sections.entries()) {
      const next = inside(h)
      if (next) return { ...step, sections: step.sections.map((x, j) => (j === i ? { ...x, steps: next } : x)) }
    }
    return undefined
  }
  if (step.kind !== "loop" && step.kind !== "opt") return undefined
  const next = inside(step)
  return next && { ...step, steps: next }
}

// シーケンスステップ id の在る所（入る先と、その並びの何番目か）
export interface Place {
  into?: string
  index: number
}
export function placeOf(steps: readonly Step[], id: string, into?: string): Place | undefined {
  const index = steps.findIndex(s => s.id === id)
  if (index >= 0) return { ...(into === undefined ? {} : { into }), index }
  for (const s of steps)
    for (const h of holdersOf(s)) {
      const found = placeOf(h.steps, id, h.id)
      if (found) return found
    }
  return undefined
}

export const stepOf = (steps: readonly Step[], id: string): Step | undefined => flatSteps(steps).find(s => s.id === id)
export const sectionOf = (steps: readonly Step[], id: string): Section | undefined =>
  flatSteps(steps)
    .flatMap(s => (s.kind === "alt" ? s.sections : []))
    .find(s => s.id === id)

export const addSteps = (
  steps: readonly Step[],
  added: readonly Step[],
  at: { into?: string; index?: number },
): Step[] | undefined =>
  withList(steps, at.into, list => {
    const index = at.index ?? list.length
    return index > list.length ? undefined : [...list.slice(0, index), ...added, ...list.slice(index)]
  })

const replaced = (steps: readonly Step[], id: string, by: readonly Step[]): Step[] | undefined => {
  const at = placeOf(steps, id)
  return at && withList(steps, at.into, list => list.flatMap(s => (s.id === id ? by : [s])))
}

export const removeStep = (steps: readonly Step[], id: string): Step[] | undefined => replaced(steps, id, [])
export const putStep = (steps: readonly Step[], step: Step): Step[] | undefined => replaced(steps, step.id, [step])

// 区切り section を持つ分岐
export const altWith = (steps: readonly Step[], section: string): Alt | undefined =>
  flatSteps(steps).flatMap(s => (s.kind === "alt" && s.sections.some(x => x.id === section) ? [s] : []))[0]

// 分岐の区切り section.id を section に替える（change が undefined を返せば、その区切りを消す。区切りは 2 つより減らせない）
const changeSection = (
  steps: readonly Step[],
  id: string,
  change: (section: Section) => Section | undefined,
): Step[] | undefined => {
  const alt = altWith(steps, id)
  if (!alt) return undefined
  const sections = alt.sections.flatMap(x => (x.id === id ? (change(x) ?? []) : x))
  return sections.length < 2 ? undefined : putStep(steps, { ...alt, sections })
}
export const putSection = (steps: readonly Step[], section: Section) => changeSection(steps, section.id, () => section)
export const removeSection = (steps: readonly Step[], id: string) => changeSection(steps, id, () => undefined)

// シーケンスステップ id を、入る先の、自分を除いた並びの index へ移す（自分の中へは移せない）
export function moveStep(
  steps: readonly Step[],
  id: string,
  at: { into?: string; index?: number },
): Step[] | undefined {
  const step = stepOf(steps, id)
  const rest = removeStep(steps, id)
  return step && rest && addSteps(rest, [step], at)
}

// 続いて並ぶシーケンスステップ ids を、くり返し・条件の 1 つか、分岐の最初の区切りに入れる（id は変えない。続いていなければ undefined）
export function wrapSteps(
  steps: readonly Step[],
  ids: readonly string[],
  as: { kind: BlockKind | "alt"; caption: string },
  makeId: () => string,
): { steps: Step[]; id: string } | undefined {
  const places = ids.map(id => placeOf(steps, id))
  const first = places[0]
  if (!first || places.some(p => !p || p.into !== first.into)) return undefined
  const order = places.flatMap(p => (p ? [p.index] : [])).sort((a, b) => a - b)
  const start = order[0]
  if (start === undefined || order.some((x, i) => x !== start + i)) return undefined
  const id = makeId()
  const next = withList(steps, first.into, list => {
    const inside = list.slice(start, start + ids.length)
    const outer: Step =
      as.kind === "alt"
        ? {
            kind: "alt",
            id,
            sections: [
              { id: makeId(), caption: as.caption, steps: inside },
              { id: makeId(), caption: "", steps: [] },
            ],
          }
        : { kind: as.kind, id, caption: as.caption, steps: inside }
    return [...list.slice(0, start), outer, ...list.slice(start + ids.length)]
  })
  return next && { steps: next, id }
}

// 囲み id を外し、中のシーケンスステップをその場に残す（囲みでなければ undefined）
export function unwrapStep(steps: readonly Step[], id: string): Step[] | undefined {
  const step = stepOf(steps, id)
  const holders = step ? holdersOf(step) : []
  return holders.length === 0
    ? undefined
    : replaced(
        steps,
        id,
        holders.flatMap(h => h.steps),
      )
}

// ライフライン id を消す: その端の矢印も消し、補足は残る端のライフラインだけに縮める（端が残らなければ消す）。
// removed は、一緒に消えたシーケンスステップの id。最後の 1 つは消せない（undefined）
export function removeLifeline(data: Sequence, id: string): (Sequence & { removed: string[] }) | undefined {
  const lifelines = data.lifelines.filter(l => l.id !== id)
  if (lifelines.length === data.lifelines.length || lifelines.length === 0) return undefined
  const removed: string[] = []
  const kept = (steps: readonly Step[]): Step[] =>
    steps.flatMap((s): Step[] => {
      if (s.kind === "alt") return [{ ...s, sections: s.sections.map(x => ({ ...x, steps: kept(x.steps) })) }]
      if (s.kind === "loop" || s.kind === "opt") return [{ ...s, steps: kept(s.steps) }]
      if (s.from !== id && s.to !== id) return [s]
      if (s.kind === "remark") {
        const stays = s.from === id ? s.to : s.from
        if (stays !== undefined && stays !== id) return [{ kind: "remark", id: s.id, from: stays, caption: s.caption }]
      }
      removed.push(s.id)
      return []
    })
  return { lifelines, steps: kept(data.steps), removed }
}

// ライフライン id を、自分を除いた並びの index へ移す
export function moveLifeline(data: Sequence, id: string, index: number): Sequence | undefined {
  const moving = data.lifelines.find(l => l.id === id)
  const rest = data.lifelines.filter(l => l.id !== id)
  if (!moving || index > rest.length) return undefined
  return { ...data, lifelines: [...rest.slice(0, index), moving, ...rest.slice(index)] }
}

// 番号を振る設定のときの、矢印の番号（上から順。1 から）
export const arrowNumbers = (steps: readonly Step[]): Map<string, number> =>
  new Map(
    flatSteps(steps)
      .filter(isArrow)
      .map((s, i) => [s.id, i + 1]),
  )
