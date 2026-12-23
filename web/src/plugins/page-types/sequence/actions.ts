// シーケンス図のアクション: シーケンスステップを足す（id の無い入れ子で受け、全部に id を振って返す）・書き換える・消す・移す・囲む・囲みを外す・分岐の区切りを足す、
// ライフラインを足す・書き換える・消す・移す。どれもページのフィールド lifelines・steps を書き換え、書き換えた図が紙に入らなければ断る。
// シーケンス図のプレゼンテーションについて来る
import { z } from "zod"
import type { CoreCatalog, Declined, ItemPage } from "../../../plugin-api"
import { ColorSchema, contentIdMaker, declined, enumRef, growOf, pageContext } from "../../base"
import {
  addSteps,
  moveLifeline,
  moveStep,
  placeOf,
  putSection,
  putStep,
  removeLifeline,
  removeSection,
  removeStep,
  sectionOf,
  stepOf,
  unwrapStep,
  wrapSteps,
} from "./edit"
import { overflowOf } from "./fit"
import { kit } from "./kit"
import { LIFELINE_ICON_ID } from "./lifeline-icon"
import { giveStepIds, NewStepSchema } from "./new-step"
import { type Picture, PictureSchema, pictureProblem, pictureSchemaIn } from "./picture"
import {
  ARROW_KINDS,
  BLOCK_KINDS,
  captionText,
  flatSteps,
  holdersOf,
  isArrow,
  isBlock,
  lostLifeline,
  nameText,
  type Sequence,
  type Step,
  sequenceOf,
} from "./steps"

const ON_SEQUENCES = { presentations: [kit.name("sequence")] }
const ID = z.string().min(1)
const INDEX = z.number().int().min(0)
const INTO = ID.optional().describe("A loop, an opt or a section of an alt; without it, the outermost steps.")

// ページ page の中身と、中身を替えたページを作る関数（シーケンス図でない・無いライフラインを指す・替えた図が紙に入らないなら断る）
function openSequence(page: ItemPage, catalog: CoreCatalog) {
  const data = sequenceOf(page)
  if (!data) return declined("the page is not a sequence diagram")
  return {
    data,
    put: (next: Sequence): ItemPage | Declined => {
      const lost = lostLifeline(next)
      if (lost !== undefined) return { declined: `there is no lifeline ${lost} on the page` }
      const written = { ...page, lifelines: next.lifelines, steps: next.steps }
      const over = overflowOf(catalog, written, pageContext(catalog, written).setting, growOf(catalog, written))
      if (over === "width")
        return { declined: "the diagram would not fit the width of the paper (shorten the names and captions)" }
      if (over === "height")
        return { declined: "the diagram would not fit the height of the paper (let the page grow, or split it)" }
      return written
    },
  }
}

const noStep = (id: string) => `there is no step ${id} on the page`
// シーケンスステップでない id の断り（分岐の区切りなら、そう伝える）
const notStep = (steps: readonly Step[], id: string) =>
  sectionOf(steps, id)
    ? `${id} is a section of an alt, not a step: give the alt itself, or the steps in the section`
    : noStep(id)
const noLifeline = (id: string) => `there is no lifeline ${id} on the page`

// 入れる先 into の並びの index の所へ入れられないわけ
function placeProblem(steps: readonly Step[], into: string | undefined, index: number | undefined): string {
  const holder = into === undefined ? true : flatSteps(steps).some(s => holdersOf(s).some(h => h.id === into))
  if (holder) return `index ${index} is past the end`
  return stepOf(steps, into ?? "")?.kind === "alt"
    ? `${into} is an alt: give the id of one of its sections`
    : `${into} is not a loop, an opt or a section of an alt on the page`
}

export const STEP_ADD = kit.defineAction({
  id: "step-add",
  attach: ON_SEQUENCES,
  aiDescription:
    "Add steps to a sequence diagram at index of into (the end without index). steps are nested: call and reply (arrows between lifelines), loop, opt and alt (they hold steps), remark. Write no ids; the ids given come back in steps in the same nesting. The bars that show a lifeline at work are drawn from the calls and their replies: there is nothing to write for them. Refused if a lifeline or into is not on the page, index is past the end, or the diagram would not fit on the paper.",
  title: "Add steps",
  target: "page",
  args: z.strictObject({ into: INTO, index: INDEX.optional(), steps: z.array(NewStepSchema).min(1) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const given = giveStepIds(args.steps, contentIdMaker(page, ctx.newId))
    const steps = addSteps(open.data.steps, given.steps, args)
    if (!steps) return { declined: placeProblem(open.data.steps, args.into, args.index) }
    const next = open.put({ ...open.data, steps })
    return "declined" in next ? next : { next, result: { steps: given.ids } }
  },
})

// 書き換えたシーケンスステップ（種類に合わない項目を書いたら、その断り）
function changed(
  step: Step,
  { kind, from, to, caption }: { kind?: string; from?: string; to?: string | null; caption?: string },
): Step | Declined {
  const none = (field: string) => ({ declined: `${field}: not for a step of kind ${step.kind}` })
  if (step.kind === "alt") return { declined: "an alt has only its sections: give the id of a section" }
  if (isBlock(step)) {
    if (from !== undefined || to !== undefined) return none("from, to")
    const by = BLOCK_KINDS.find(k => k === (kind ?? step.kind))
    const rest = { id: step.id, caption: caption ?? step.caption, steps: step.steps }
    if (!by) return none(`kind ${kind}`)
    return by === "loop" ? { kind: "loop", ...rest } : { kind: "opt", ...rest }
  }
  if (isArrow(step)) {
    if (to === null) return none("to null")
    const next = ARROW_KINDS.find(k => k === (kind ?? step.kind))
    return next
      ? { ...step, kind: next, from: from ?? step.from, to: to ?? step.to, caption: caption ?? step.caption }
      : none(`kind ${kind}`)
  }
  if (kind !== undefined) return none(`kind ${kind}`)
  const end = to === null ? undefined : (to ?? step.to)
  return {
    kind: "remark",
    id: step.id,
    from: from ?? step.from,
    ...(end === undefined ? {} : { to: end }),
    caption: caption ?? step.caption,
  }
}

export const STEP_UPDATE = kit.defineAction({
  id: "step-update",
  attach: ON_SEQUENCES,
  aiDescription:
    "Change a step of a sequence diagram; only what is given changes. caption also takes a section of an alt as step. kind turns a call into a reply and back, or a loop into an opt and back. from and to are lifelines, for arrows and remarks (to null: the remark stays on from only). Returns nothing. Refused for what the kind of the step does not have, a lifeline not on the page, or when the diagram would not fit on the paper.",
  title: "Update step",
  target: "page",
  args: z.strictObject({
    step: ID,
    kind: z.enum([...ARROW_KINDS, ...BLOCK_KINDS]).optional(),
    from: ID.optional(),
    to: ID.nullable().optional(),
    caption: captionText().optional(),
  }),
  permissionScope: "page",
  run: (page, { step: id, ...patch }, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const step = stepOf(data.steps, id)
    const section = step ? undefined : sectionOf(data.steps, id)
    if (section && (patch.kind !== undefined || patch.from !== undefined || patch.to !== undefined))
      return { declined: "a section of an alt has only a caption" }
    const by = step && changed(step, patch)
    if (by && "declined" in by) return by
    const steps = by
      ? putStep(data.steps, by)
      : section && putSection(data.steps, { ...section, caption: patch.caption ?? section.caption })
    if (!steps) return { declined: noStep(id) }
    const next = open.put({ ...data, steps })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const STEP_REMOVE = kit.defineAction({
  id: "step-remove",
  attach: ON_SEQUENCES,
  aiDescription:
    "Remove steps of a sequence diagram with the steps in them, or sections of an alt with their steps (an alt keeps at least 2 sections). To keep the steps in a loop, an opt or an alt, use @matomezu/sequence:step-unwrap. Returns nothing.",
  title: "Remove steps",
  target: "page",
  args: z.strictObject({ steps: z.array(ID).min(1) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    let steps = data.steps
    for (const id of args.steps) {
      const section = sectionOf(data.steps, id)
      if (!section && !stepOf(data.steps, id)) return { declined: noStep(id) }
      if (!sectionOf(steps, id) && !stepOf(steps, id)) continue // 先に消した物の中にあった
      const next = section ? removeSection(steps, id) : removeStep(steps, id)
      if (!next) return { declined: "an alt keeps at least 2 sections" }
      steps = next
    }
    const next = open.put({ ...data, steps })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const STEP_MOVE = kit.defineAction({
  id: "step-move",
  attach: ON_SEQUENCES,
  aiDescription:
    "Move a step of a sequence diagram, with the steps in it, to index of into (counted without the step; the end without index). Returns nothing. Refused if step is a section of an alt (move the steps in it instead), into is not on the page or is the step itself or in it, index is past the end, or the diagram would not fit on the paper.",
  title: "Move step",
  target: "page",
  args: z.strictObject({ step: ID, into: INTO, index: INDEX.optional() }),
  permissionScope: "page",
  run: (page, { step: id, ...at }, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const step = stepOf(data.steps, id)
    if (!step) return { declined: notStep(data.steps, id) }
    const steps = moveStep(data.steps, id, at)
    if (!steps) {
      const inside = flatSteps([step]).some(s => s.id === at.into || holdersOf(s).some(h => h.id === at.into))
      return { declined: inside ? `${at.into} is ${id} itself or in it` : placeProblem(data.steps, at.into, at.index) }
    }
    const next = open.put({ ...data, steps })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const STEP_WRAP = kit.defineAction({
  id: "step-wrap",
  attach: ON_SEQUENCES,
  aiDescription:
    "Put steps that follow one another in the same place of a sequence diagram into a new loop, opt or alt, where they are (their ids stay). caption is how often or on what condition; an alt takes them into its first section, with that caption, and gets an empty second one. Returns the id of the new step in step, and those of the sections of an alt in sections. Refused if the steps do not follow one another in the same place, or the diagram would not fit on the paper.",
  title: "Wrap steps",
  target: "page",
  args: z.strictObject({
    steps: z.array(ID).min(1),
    kind: z.enum([...BLOCK_KINDS, "alt"]),
    caption: captionText().optional(),
  }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const lost = args.steps.find(id => !placeOf(data.steps, id))
    if (lost !== undefined) return { declined: notStep(data.steps, lost) }
    const wrapped = wrapSteps(
      data.steps,
      args.steps,
      { kind: args.kind, caption: args.caption ?? "" },
      contentIdMaker(page, ctx.newId),
    )
    if (!wrapped) return { declined: "steps: they do not follow one another in the same place" }
    const next = open.put({ ...data, steps: wrapped.steps })
    return "declined" in next ? next : { next, result: { step: wrapped.id, sections: wrapped.sections } }
  },
})

export const STEP_UNWRAP = kit.defineAction({
  id: "step-unwrap",
  attach: ON_SEQUENCES,
  aiDescription:
    "Take away a loop, an opt or an alt of a sequence diagram and leave the steps in it where they are (those of every section, for an alt). Returns nothing. Refused for a step that holds no steps and for a section of an alt.",
  title: "Unwrap steps",
  target: "page",
  args: z.strictObject({ step: ID }),
  permissionScope: "page",
  run: (page, { step: id }, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const steps = unwrapStep(data.steps, id)
    if (!steps)
      return { declined: stepOf(data.steps, id) ? `${id} is not a loop, an opt or an alt` : notStep(data.steps, id) }
    const next = open.put({ ...data, steps })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const SECTION_ADD = kit.defineAction({
  id: "section-add",
  attach: ON_SEQUENCES,
  aiDescription:
    "Add an empty section to an alt of a sequence diagram, at index among its sections (the end without it). caption is its condition. Returns its id in section: put steps in it with @matomezu/sequence:step-add or @matomezu/sequence:step-move. Refused if alt is not an alt, index is past the end, or the diagram would not fit on the paper.",
  title: "Add section",
  target: "page",
  args: z.strictObject({ alt: ID, index: INDEX.optional(), caption: captionText().optional() }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const alt = stepOf(data.steps, args.alt)
    if (alt?.kind !== "alt") return { declined: alt ? `${args.alt} is not an alt` : notStep(data.steps, args.alt) }
    const index = args.index ?? alt.sections.length
    if (index > alt.sections.length) return { declined: `index ${index} is past the end` }
    const id = contentIdMaker(page, ctx.newId)()
    const sections = [
      ...alt.sections.slice(0, index),
      { id, caption: args.caption ?? "", steps: [] },
      ...alt.sections.slice(index),
    ]
    const steps = putStep(data.steps, { ...alt, sections })
    if (!steps) return { declined: noStep(args.alt) }
    const next = open.put({ ...data, steps })
    return "declined" in next ? next : { next, result: { section: id } }
  },
})

const lifelineAddArgs = (picture: z.ZodType<Picture>) =>
  z.strictObject({
    index: INDEX.optional(),
    caption: nameText(),
    icon: enumRef(LIFELINE_ICON_ID).optional(),
    color: ColorSchema.optional(),
    picture: picture.optional(),
  })
const lifelineUpdateArgs = (picture: z.ZodType<Picture>) =>
  z.strictObject({
    lifeline: ID,
    caption: nameText().optional(),
    icon: enumRef(LIFELINE_ICON_ID).nullable().optional(),
    color: ColorSchema.nullable().optional(),
    picture: picture.nullable().optional(),
  })

export const LIFELINE_ADD = kit.defineAction({
  id: "lifeline-add",
  attach: ON_SEQUENCES,
  aiDescription:
    "Add a lifeline (one who takes part) to a sequence diagram, at index from the left (the right end without it). picture draws a picture with the name under it instead of a box. Returns its id in lifeline. Refused if index is past the end or the diagram would not fit on the paper.",
  title: "Add lifeline",
  target: "page",
  args: lifelineAddArgs(PictureSchema),
  describeArgs: catalog => lifelineAddArgs(pictureSchemaIn(catalog)),
  permissionScope: "page",
  run: (page, { index, ...rest }, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const problem = rest.picture ? pictureProblem(ctx.catalog, rest.picture) : null
    if (problem !== null) return { declined: problem }
    const { data } = open
    const at = index ?? data.lifelines.length
    if (at > data.lifelines.length) return { declined: `index ${at} is past the end` }
    const id = contentIdMaker(page, ctx.newId)()
    const lifelines = [...data.lifelines.slice(0, at), { id, ...rest }, ...data.lifelines.slice(at)]
    const next = open.put({ ...data, lifelines })
    return "declined" in next ? next : { next, result: { lifeline: id } }
  },
})

export const LIFELINE_UPDATE = kit.defineAction({
  id: "lifeline-update",
  attach: ON_SEQUENCES,
  aiDescription:
    "Change a lifeline of a sequence diagram: its name (caption), its picture (a picture with the name under it instead of a box; null for the box), the icon in the box, and the color of the box or of the shape (a service icon keeps its own colors). null removes them. Only what is given changes. Returns nothing. Refused when the diagram would not fit on the paper.",
  title: "Update lifeline",
  target: "page",
  args: lifelineUpdateArgs(PictureSchema),
  describeArgs: catalog => lifelineUpdateArgs(pictureSchemaIn(catalog)),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    if (!data.lifelines.some(l => l.id === args.lifeline)) return { declined: noLifeline(args.lifeline) }
    const problem = args.picture ? pictureProblem(ctx.catalog, args.picture) : null
    if (problem !== null) return { declined: problem }
    const lifelines = data.lifelines.map(l => {
      if (l.id !== args.lifeline) return l
      const icon = args.icon === null ? undefined : (args.icon ?? l.icon)
      const color = args.color === null ? undefined : (args.color ?? l.color)
      const picture = args.picture === null ? undefined : (args.picture ?? l.picture)
      return {
        id: l.id,
        caption: args.caption ?? l.caption,
        ...(icon === undefined ? {} : { icon }),
        ...(color === undefined ? {} : { color }),
        ...(picture === undefined ? {} : { picture }),
      }
    })
    const next = open.put({ ...data, lifelines })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const LIFELINE_REMOVE = kit.defineAction({
  id: "lifeline-remove",
  attach: ON_SEQUENCES,
  aiDescription:
    "Remove a lifeline of a sequence diagram. The arrows from and to it go too, and a remark that spans to it stays on its other end; the steps that went come back in removed. Refused for the last lifeline.",
  title: "Remove lifeline",
  target: "page",
  args: z.strictObject({ lifeline: ID }),
  permissionScope: "page",
  run: (page, { lifeline }, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const cut = removeLifeline(data, lifeline)
    if (!cut)
      return {
        declined: data.lifelines.some(l => l.id === lifeline)
          ? "a sequence diagram keeps at least 1 lifeline"
          : noLifeline(lifeline),
      }
    const { removed, ...rest } = cut
    const next = open.put(rest)
    return "declined" in next ? next : { next, result: { removed } }
  },
})

export const LIFELINE_MOVE = kit.defineAction({
  id: "lifeline-move",
  attach: ON_SEQUENCES,
  aiDescription:
    "Move a lifeline of a sequence diagram to index from the left (counted without it). Its arrows follow. Returns nothing. Refused if index is past the end or the diagram would not fit on the paper.",
  title: "Move lifeline",
  target: "page",
  args: z.strictObject({ lifeline: ID, index: INDEX }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const open = openSequence(page, ctx.catalog)
    if ("declined" in open) return open
    const { data } = open
    const moved = moveLifeline(data, args.lifeline, args.index)
    if (!moved)
      return {
        declined: data.lifelines.some(l => l.id === args.lifeline)
          ? `index ${args.index} is past the end`
          : noLifeline(args.lifeline),
      }
    const next = open.put(moved)
    return "declined" in next ? next : { next, result: {} }
  },
})
