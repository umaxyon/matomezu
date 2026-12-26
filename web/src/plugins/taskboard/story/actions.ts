// ストーリーのアクション。足す・直す・閉じる・開け直す・消す・矢印を足す・外すは AI も行える。
// 閉じたプロジェクトにストーリーを足せないのは、認可ステップ closed-project が守る。
// ストーリーの地図の位置（格子の目）は同じプロジェクトのストーリーと重ねず、足すときに位置が無ければ空いた目に置く（位置の計算は AI に任せない）

import { z as zod } from "zod"
import { type ActionContext, idInText, idRef, NO_RECORD, parsedRecord, REMOVED } from "../../../plugin-api"
import { proposable, proposedChange } from "../../base"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { projectOf } from "../project/actions"
import { DUE, POS, STORY, STORY_NAME_MAX, STORY_NUMBER_MAX, type Story, storyLabel } from "./story"
import { arrowShape, blockedArrows, type Cell, cellKey, firstFreeCell } from "./story-map"

const NO_DUE = "none" // 期限を外すときの、story-update の due の値
const ARROW_BLOCKED = "a card is in the way of the arrow: move the cards so that the arrow can run across and down"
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

// 読んだストーリー（ctx.records）のうち、プロジェクト project の物
const storiesOf = (records: Readonly<Record<string, unknown>> | undefined, project: string): Story[] =>
  Object.values(records ?? {}).flatMap(r => {
    const s = parsedRecord(STORY, r)
    return s !== NO_RECORD && s.project === project ? [s] : []
  })

// カードの置き場が変わったあとの stories で、カードに塞がれた矢印を外す。返すのは宛先のストーリー self（外したあと）と、直すほかのストーリー
function unblocked(
  stories: readonly Story[],
  self: Story,
  now: string,
): { self: Story; others: { id: string; record: Story }[] } {
  const blocked = blockedArrows(stories)
  const cut = (s: Story): Story | undefined => {
    const gone = blocked.filter(b => b.from === s.id).map(b => b.to)
    return gone.length === 0 ? undefined : { ...s, links: s.links.filter(l => !gone.includes(l)), updatedAt: now }
  }
  return {
    self: cut(self) ?? self,
    others: stories.flatMap(s => {
      if (s.id === self.id) return []
      const next = cut(s)
      return next ? [{ id: s.id, record: next }] : []
    }),
  }
}

// 新しいストーリー。番号 number と目 pos が空いているかは、呼ぶ側が確かめる
export const newStory = (
  ctx: Pick<ActionContext, "newId" | "now">,
  given: Pick<Story, "project" | "number" | "name" | "pos" | "createdBy"> & Partial<Pick<Story, "body" | "due">>,
): Story => ({
  id: ctx.newId(),
  project: given.project,
  number: given.number,
  name: given.name,
  body: given.body ?? "",
  prompt: "",
  closed: false,
  ...(given.due === undefined ? {} : { due: given.due }),
  pos: given.pos,
  links: [],
  createdAt: ctx.now,
  createdBy: given.createdBy,
  updatedAt: ctx.now,
})

export const STORY_ADD = kit.defineAction({
  id: "story-add",
  title: "add story",
  aiDescription: `Add a story to the project (its id). name is up to ${STORY_NAME_MAX} characters, body is markdown (its aim and when it is done), due is the date it is due (YYYY-MM-DD; left out: none). pos is its card's cell on the story map (left out: the first empty cell from the top left, row by row; refused when another story of the project is in it). Arrows of other stories that the card now stands in the way of are taken off (an arrow never runs over a card). A project has at most ${STORY_NUMBER_MAX} stories, counted with the removed ones (numbers are never reused). Refused when the project is closed. Returns the story's id and number, and the number with the story prefix of the project as label (such as S01).`,
  target: STORY.id,
  reads: (args, actor) => [
    { subject: PROJECT.id, id: args.project },
    // 置いたカードに塞がれる矢印を外すので、プロジェクトのストーリーを全部読む
    { subject: STORY.id, where: [{ key: "project", eq: args.project }] },
    ...readsBy(actor),
  ],
  args: zod.strictObject({
    project: idRef(zod.string().min(1)),
    name: zod.string().trim().min(1).max(STORY_NAME_MAX),
    body: zod.string().optional(),
    due: DUE.optional(),
    pos: POS.optional(),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this adds a new story: leave on out" }
    const project = projectOf(ctx, args.project)
    if (project === NO_RECORD) return { declined: "the project is not there" }
    if (!ctx.number) return { declined: "no story number is given to this action" }
    const number = ctx.number(project.id)
    if (number > STORY_NUMBER_MAX)
      return { declined: `the project has had ${STORY_NUMBER_MAX} stories already: no story can be added to it` }
    const stories = storiesOf(ctx.records?.[STORY.id], project.id)
    const cells = stories.map(s => s.pos)
    if (args.pos !== undefined && taken(cells, args.pos)) return { declined: CELL_TAKEN }
    const pos = args.pos ?? firstFreeCell(cells)
    if (pos === undefined) return { declined: "the story map of the project has no empty cell" }
    const createdBy = byOf(ctx.actor, ctx)
    if (!createdBy) return { declined: "the workroom of the AI is not there" }
    const story = newStory(ctx, {
      project: project.id,
      number,
      name: args.name,
      body: args.body,
      due: args.due,
      pos,
      createdBy,
    })
    const { others } = unblocked([...stories, story], story, ctx.now)
    return {
      next: story,
      result: { story: story.id, number, label: storyLabel(project.storyPrefix, number) },
      others,
    }
  },
})

export const STORY_UPDATE = kit.defineAction({
  id: "story-update",
  title: "update story",
  aiDescription:
    "Change the name, the body, the due date (due: YYYY-MM-DD, or none to take it off) or the cell of its card on the story map (pos; refused when another story of the project is in it; the arrows, its own and other stories', that can no longer be drawn without running over a card are taken off) of the story named by on.record. The project and the number of a story do not change. The time of the last change moves only when something changed.",
  target: STORY.id,
  // 位置を変えるときだけ、ほかのストーリーを読む（塞がれた矢印を外す。プロジェクトは宛先のストーリーで決まるので、全部を読んで絞る）
  reads: args => (args.pos === undefined ? [] : [{ subject: STORY.id, where: [] }]),
  args: zod.strictObject({
    name: zod.string().trim().min(1).max(STORY_NAME_MAX).optional(),
    body: zod.string().optional(),
    due: zod.union([DUE, zod.literal(NO_DUE)]).optional(),
    pos: POS.optional(),
  }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story to change with on.record" }
    const others =
      args.pos === undefined ? [] : storiesOf(ctx.records?.[STORY.id], now.project).filter(s => s.id !== now.id)
    if (
      args.pos !== undefined &&
      taken(
        others.map(s => s.pos),
        args.pos,
      )
    )
      return { declined: CELL_TAKEN }
    const { due: _was, ...kept } = now
    const due = args.due === undefined ? now.due : args.due === NO_DUE ? undefined : args.due
    const next: Story = {
      ...kept,
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(args.body === undefined ? {} : { body: args.body }),
      ...(due === undefined ? {} : { due }),
      ...(args.pos === undefined ? {} : { pos: args.pos }),
    }
    // キーの順が作ったときと違っても、項目ごとに比べる（JSON.stringify の比べだと期限のあるストーリーで変わった扱いになる）
    const changed = ([...new Set([...Object.keys(next), ...Object.keys(now)])] as (keyof Story)[]).some(
      k => JSON.stringify(next[k]) !== JSON.stringify(now[k]),
    )
    const written = changed ? { ...next, updatedAt: ctx.now } : now
    if (args.pos === undefined || !changed) return { next: written, result: {} }
    const after = unblocked([...others, written], written, ctx.now)
    return { next: after.self, result: {}, others: after.others }
  },
})

const PROMPT_ARGS = zod.strictObject({ prompt: zod.string() })

// プロンプト（AI への指示）を書くのは利用者だけなので、ほかの直しと分けた、利用者だけのアクションにする（AI は利用者に頼める）
export const STORY_PROMPT = kit.defineAction({
  id: "story-prompt-write",
  title: "write story prompt",
  aiDescription: "Write the prompt of the story named by on.record (only the user).",
  target: STORY.id,
  userOnly: true,
  args: PROMPT_ARGS,
  proposable: proposable(PROMPT_ARGS, {
    reads: (_, on) => (on === NO_RECORD ? [] : [{ subject: STORY.id, id: on }]),
    changes: (args, on, read) => {
      const now = on === NO_RECORD ? NO_RECORD : parsedRecord(STORY, read.record(STORY.id, on))
      if (now === NO_RECORD) return { declined: "name the story with on.record" }
      return proposedChange(
        [{ message: kit.message("Story “{name}”"), params: { name: now.name } }, { message: kit.message("Prompt") }],
        { text: now.prompt },
        { text: args.prompt },
      )
    },
  }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story with on.record" }
    if (args.prompt === now.prompt) return { next: now, result: {} }
    return { next: { ...now, prompt: args.prompt, updatedAt: ctx.now }, result: {} }
  },
})

export const STORY_CLOSE = kit.defineAction({
  id: "story-close",
  title: "close story",
  aiDescription:
    "Close the story named by on.record: no ticket can be put into it until it is reopened. The tickets in it stay.",
  target: STORY.id,
  args: zod.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story to close with on.record" }
    if (now.closed) return { declined: "the story is closed already" }
    return { next: { ...now, closed: true, updatedAt: ctx.now }, result: {} }
  },
})

export const STORY_REOPEN = kit.defineAction({
  id: "story-reopen",
  title: "reopen story",
  aiDescription: "Reopen the closed story named by on.record.",
  target: STORY.id,
  args: zod.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story to reopen with on.record" }
    if (!now.closed) return { declined: "the story is not closed" }
    return { next: { ...now, closed: false, updatedAt: ctx.now }, result: {} }
  },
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
    if (now === NO_RECORD) return { declined: "name the story to remove with on.record" }
    const pointing = storiesOf(ctx.records?.[STORY.id], now.project).filter(
      s => s.id !== now.id && s.links.includes(now.id),
    )
    return {
      next: REMOVED,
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
  const s = parsedRecord(STORY, ctx.record?.(STORY.id, target))
  return s !== NO_RECORD && s.project === now.project ? s : undefined
}

export const STORY_LINK = kit.defineAction({
  id: "story-link",
  title: "link story",
  aiDescription:
    "Draw an arrow on the story map from the story named by on.record to the story target (another story of the same project). An arrow only shows an order or a relation: it stops nothing. Two stories have at most one arrow each way. An arrow runs only across and down (in a straight line, bent once between two neighbouring columns, or in an L) and never over a card: refused when another card is in the way (move the cards first).",
  target: STORY.id,
  // 間を塞ぐカードを見るので、ほかのストーリーの目も読む（プロジェクトは宛先のストーリーで決まるので、全部の索引キーを読んで絞る）
  reads: args => [
    { subject: STORY.id, id: args.target },
    { subject: STORY.id, where: [], keysOnly: true },
  ],
  args: zod.strictObject({ target: idRef(zod.string().min(1)) }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story the arrow starts from with on.record" }
    if (args.target === now.id) return { declined: "an arrow cannot point to its own story" }
    const target = targetOf(now, args.target, ctx)
    if (!target) return { declined: "target is not a story of the same project" }
    if (now.links.includes(args.target))
      return { declined: `the arrow to story ${idInText(args.target)} is there already` }
    if (arrowShape(now.pos, target.pos, takenCells(ctx.keys?.[STORY.id], now.project)) === undefined)
      return { declined: ARROW_BLOCKED }
    return { next: { ...now, links: [...now.links, args.target], updatedAt: ctx.now }, result: {} }
  },
})

export const STORY_UNLINK = kit.defineAction({
  id: "story-unlink",
  title: "unlink story",
  aiDescription: "Take off the arrow on the story map from the story named by on.record to the story target.",
  target: STORY.id,
  args: zod.strictObject({ target: idRef(zod.string().min(1)) }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the story the arrow starts from with on.record" }
    if (!now.links.includes(args.target))
      return { declined: `the story has no arrow to story ${idInText(args.target)}` }
    return { next: { ...now, links: now.links.filter(l => l !== args.target), updatedAt: ctx.now }, result: {} }
  },
})
