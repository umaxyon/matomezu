// ストーリーのアクション。足す・直す・閉じる・開け直す・消す・矢印を足す・外すは AI も行え、プロンプト（AI への指示）を書くのは利用者だけ。
// 閉じたプロジェクトにストーリーを足せないのは、認可ステップ closed-project が守る。
// ストーリーの地図の位置（格子の目）は同じプロジェクトのストーリーと重ねず、足すときに位置が無ければ空いた目に置く（位置の計算は AI に任せない）
import { z as zod } from "zod"
import { isUser } from "../../../plugin-api"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { projectOf } from "../project/actions"
import { DUE, POS, STORY, STORY_NAME_MAX, STORY_NUMBER_MAX, type Story, storyLabel } from "./story"
import { type Cell, cellKey, firstFreeCell } from "./story-map"

const NO_DUE = "none" // 期限を外すときの、story-update の due の値
const PROMPT_REFUSAL = "only the user writes the prompt of a story: leave prompt out"
const CELL_TAKEN = "another story of the project is in that cell of the story map: choose an empty cell"

// 読んだストーリーの索引キー（ctx.keys）から、プロジェクト project のストーリー（except のほか）が使っている目
function takenCells(
  keys: Readonly<Record<string, { project?: string; cell?: string }>> | undefined,
  project: string,
  except?: string,
): Cell[] {
  return Object.entries(keys ?? {}).flatMap(([id, k]) => {
    if (id === except || k.project !== project || k.cell === undefined) return []
    const [x, y] = k.cell.split(",").map(Number)
    return x === undefined || y === undefined ? [] : [{ x, y }]
  })
}
const taken = (cells: readonly Cell[], c: Cell) => cells.some(t => cellKey(t) === cellKey(c))

export const STORY_ADD = kit.defineAction({
  id: "story-add",
  title: "add story",
  aiDescription: `Add a story to the project (its id). name is up to ${STORY_NAME_MAX} characters, body is markdown (its aim and when it is done), due is the date it is due (YYYY-MM-DD; left out: none). pos is its card's cell on the story map (left out: the first empty cell from the top left, row by row; refused when another story of the project is in it). prompt is only for the user. A project has at most ${STORY_NUMBER_MAX} stories, counted with the removed ones (numbers are never reused). Refused when the project is closed. Returns the story's id and number, and the number with the story prefix of the project as label (such as S01).`,
  target: STORY.id,
  reads: (args, actor) => [
    { subject: PROJECT.id, id: args.project },
    { subject: STORY.id, where: [{ key: "project", eq: args.project }], keysOnly: true },
    ...readsBy(actor),
  ],
  args: zod.strictObject({
    project: zod.string().min(1),
    name: zod.string().trim().min(1).max(STORY_NAME_MAX),
    body: zod.string().optional(),
    prompt: zod.string().optional(),
    due: DUE.optional(),
    pos: POS.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    if (args.prompt !== undefined && !isUser(ctx.actor)) return { declined: PROMPT_REFUSAL }
    const project = projectOf(ctx, args.project)
    if (!project) return { declined: "the project is not there" }
    if (!ctx.number) return null
    const number = ctx.number(project.id)
    if (number > STORY_NUMBER_MAX)
      return { declined: `the project has had ${STORY_NUMBER_MAX} stories already: no story can be added to it` }
    const cells = takenCells(ctx.keys?.[STORY.id], project.id)
    if (args.pos !== undefined && taken(cells, args.pos)) return { declined: CELL_TAKEN }
    const pos = args.pos ?? firstFreeCell(cells)
    if (pos === undefined) return { declined: "the story map of the project has no empty cell" }
    const createdBy = byOf(ctx.actor, ctx)
    if (!createdBy) return { declined: "the workroom of the AI is not there" }
    const story: Story = {
      id: ctx.newId(),
      project: project.id,
      number,
      name: args.name,
      body: args.body ?? "",
      prompt: args.prompt ?? "",
      closed: false,
      ...(args.due === undefined ? {} : { due: args.due }),
      pos,
      links: [],
      createdAt: ctx.now,
      createdBy,
      updatedAt: ctx.now,
    }
    return {
      next: story,
      result: { story: story.id, number, label: storyLabel(project.storyPrefix, number) },
    }
  },
})

export const STORY_UPDATE = kit.defineAction({
  id: "story-update",
  title: "update story",
  aiDescription:
    "Change the name, the body, the due date (due: YYYY-MM-DD, or none to take it off), the cell of its card on the story map (pos; refused when another story of the project is in it) or the prompt (only the user) of the story named by on.record. The project and the number of a story do not change. The time of the last change moves only when something changed.",
  target: STORY.id,
  // 位置を変えるときだけ、ほかのストーリーの目を読む（プロジェクトは宛先のストーリーで決まるので、全部の索引キーを読んで絞る）
  reads: args => (args.pos === undefined ? [] : [{ subject: STORY.id, where: [], keysOnly: true }]),
  args: zod.strictObject({
    name: zod.string().trim().min(1).max(STORY_NAME_MAX).optional(),
    body: zod.string().optional(),
    prompt: zod.string().optional(),
    due: zod.union([DUE, zod.literal(NO_DUE)]).optional(),
    pos: POS.optional(),
  }),
  run: (now, args, ctx) => {
    if (now === "none") return null
    if (args.prompt !== undefined && args.prompt !== now.prompt && !isUser(ctx.actor))
      return { declined: PROMPT_REFUSAL }
    if (args.pos !== undefined && taken(takenCells(ctx.keys?.[STORY.id], now.project, now.id), args.pos))
      return { declined: CELL_TAKEN }
    const { due: _was, ...kept } = now
    const due = args.due === undefined ? now.due : args.due === NO_DUE ? undefined : args.due
    const next: Story = {
      ...kept,
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(args.body === undefined ? {} : { body: args.body }),
      ...(args.prompt === undefined ? {} : { prompt: args.prompt }),
      ...(due === undefined ? {} : { due }),
      ...(args.pos === undefined ? {} : { pos: args.pos }),
    }
    const changed = JSON.stringify(next) !== JSON.stringify(now)
    return { next: changed ? { ...next, updatedAt: ctx.now } : now, result: {} }
  },
})

export const STORY_CLOSE = kit.defineAction({
  id: "story-close",
  title: "close story",
  aiDescription:
    "Close the story named by on.record: no ticket can be put into it until it is reopened. The tickets in it stay.",
  target: STORY.id,
  args: zod.strictObject({}),
  run: (now, _args, ctx) =>
    now === "none" || now.closed ? null : { next: { ...now, closed: true, updatedAt: ctx.now }, result: {} },
})

export const STORY_REOPEN = kit.defineAction({
  id: "story-reopen",
  title: "reopen story",
  aiDescription: "Reopen the closed story named by on.record.",
  target: STORY.id,
  args: zod.strictObject({}),
  run: (now, _args, ctx) =>
    now === "none" || !now.closed ? null : { next: { ...now, closed: false, updatedAt: ctx.now }, result: {} },
})

export const STORY_REMOVE = kit.defineAction({
  id: "story-remove",
  title: "remove story",
  aiDescription:
    "Remove the story named by on.record. Its number is not used again. Its tickets stay and belong to no story. The arrows of other stories to it are taken off.",
  target: STORY.id,
  // 矢印でこのストーリーを指すほかのストーリーを、同じ書き込みで直す（プロジェクトは宛先のストーリーで決まるので、全部を読んで絞る）
  reads: () => [{ subject: STORY.id, where: [] }],
  args: zod.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return null
    const pointing = Object.values(ctx.records?.[STORY.id] ?? {}).filter(
      (s): s is Story =>
        (s as Story).project === now.project && (s as Story).id !== now.id && (s as Story).links.includes(now.id),
    )
    return {
      next: "removed",
      result: {},
      others: pointing.map(s => ({
        id: s.id,
        record: { ...s, links: s.links.filter(l => l !== now.id), updatedAt: ctx.now },
      })),
    }
  },
})

// 矢印の先のストーリー（引数 target）が、宛先のストーリー now と同じプロジェクトにあるか
function targetOf(now: Story, target: string, ctx: { record?(subject: string, id: string): unknown }) {
  const s = ctx.record?.(STORY.id, target)
  return typeof s === "object" && s !== null && (s as Story).project === now.project ? (s as Story) : undefined
}

export const STORY_LINK = kit.defineAction({
  id: "story-link",
  title: "link story",
  aiDescription:
    "Draw an arrow on the story map from the story named by on.record to the story target (another story of the same project). An arrow only shows an order or a relation: it stops nothing. Two stories have at most one arrow each way.",
  target: STORY.id,
  reads: args => [{ subject: STORY.id, id: args.target }],
  args: zod.strictObject({ target: zod.string().min(1) }),
  run: (now, args, ctx) => {
    if (now === "none") return null
    if (args.target === now.id) return { declined: "an arrow cannot point to its own story" }
    if (!targetOf(now, args.target, ctx)) return { declined: "target is not a story of the same project" }
    if (now.links.includes(args.target)) return null
    return { next: { ...now, links: [...now.links, args.target], updatedAt: ctx.now }, result: {} }
  },
})

export const STORY_UNLINK = kit.defineAction({
  id: "story-unlink",
  title: "unlink story",
  aiDescription: "Take off the arrow on the story map from the story named by on.record to the story target.",
  target: STORY.id,
  args: zod.strictObject({ target: zod.string().min(1) }),
  run: (now, args, ctx) =>
    now === "none" || !now.links.includes(args.target)
      ? null
      : { next: { ...now, links: now.links.filter(l => l !== args.target), updatedAt: ctx.now }, result: {} },
})
