// ストーリーのアクション。足す・直す・閉じる・開け直す・消すは AI も行え、プロンプト（AI への指示）を書くのは利用者だけ。
// 閉じたプロジェクトにストーリーを足せないのは、認可ステップ closed-project が守る
import { z as zod } from "zod"
import { isUser } from "../../../plugin-api"
import { byOf, readsBy } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { projectOf } from "../project/actions"
import { DUE, STORY, STORY_NAME_MAX, STORY_NUMBER_MAX, type Story, storyLabel } from "./story"

const NO_DUE = "none" // 期限を外すときの、story-update の due の値
const PROMPT_REFUSAL = "only the user writes the prompt of a story: leave prompt out"

export const STORY_ADD = kit.defineAction({
  id: "story-add",
  title: "add story",
  aiDescription: `Add a story to the project (its id). name is up to ${STORY_NAME_MAX} characters, body is markdown (its aim and when it is done), due is the date it is due (YYYY-MM-DD; left out: none). prompt is only for the user. A project has at most ${STORY_NUMBER_MAX} stories, counted with the removed ones (numbers are never reused). Refused when the project is closed. Returns the story's id and number, and the number with the story prefix of the project as label (such as S01).`,
  target: STORY.id,
  reads: (args, actor) => [{ subject: PROJECT.id, id: args.project }, ...readsBy(actor)],
  args: zod.strictObject({
    project: zod.string().min(1),
    name: zod.string().trim().min(1).max(STORY_NAME_MAX),
    body: zod.string().optional(),
    prompt: zod.string().optional(),
    due: DUE.optional(),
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
    "Change the name, the body, the due date (due: YYYY-MM-DD, or none to take it off) or the prompt (only the user) of the story named by on.record. The project and the number of a story do not change. The time of the last change moves only when something changed.",
  target: STORY.id,
  args: zod.strictObject({
    name: zod.string().trim().min(1).max(STORY_NAME_MAX).optional(),
    body: zod.string().optional(),
    prompt: zod.string().optional(),
    due: zod.union([DUE, zod.literal(NO_DUE)]).optional(),
  }),
  run: (now, args, ctx) => {
    if (now === "none") return null
    if (args.prompt !== undefined && args.prompt !== now.prompt && !isUser(ctx.actor))
      return { declined: PROMPT_REFUSAL }
    const { due: _was, ...kept } = now
    const due = args.due === undefined ? now.due : args.due === NO_DUE ? undefined : args.due
    const next: Story = {
      ...kept,
      ...(args.name === undefined ? {} : { name: args.name }),
      ...(args.body === undefined ? {} : { body: args.body }),
      ...(args.prompt === undefined ? {} : { prompt: args.prompt }),
      ...(due === undefined ? {} : { due }),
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
    "Remove the story named by on.record. Its number is not used again. Its tickets stay and belong to no story.",
  target: STORY.id,
  args: zod.strictObject({}),
  run: now => (now === "none" ? null : { next: "removed", result: {} }),
})
