// モデル試験を始める・進みを記録する・終えるアクション（利用者だけ。行うのは、試験を進める窓）。画面の履歴には入れない
import { z } from "zod"
import { type ActionContext, idRef, isAI, NO_RECORD, REMOVED, workroomOfActor } from "../../plugin-api"
import { ANSWER_SHEET, type AnswerSheet, aiProgramOf, PARTICIPANT, WORKROOM, workroomIn, workroomNameIn } from "../base"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { askText, CLEAR_TEXT, nudgeText, WORKFLOW_NUDGE_TEXT } from "./tasks"
import {
  EFFORT,
  INTERRUPTIONS,
  isNextItem,
  MODEL,
  PROJECT,
  RESULT,
  RefusalsSchema,
  RUNS_MAX,
  TRIAL,
  type Trial,
  type TrialResult,
  type TrialRun,
  WORKFLOW_RESULT,
  type WorkflowResult,
  type WorkflowRun,
} from "./trial"
import { ASKED, FINISHED, TriedWorkflowSchema, WorkflowRunSchema, type WorkflowSteps } from "./workflow-part"

export const TRIAL_START = kit.defineAction({
  id: "trial-start",
  title: "Start a model trial",
  aiDescription:
    "Start a model trial for a participant that is in a workroom (only the user). project is the project of the trial and ticket its ticket, which is the current work of the workroom already. Refused when the workroom has a work to hand over, or a trial of the participant is running. workflow: what to try of the workflow of a project, instead of the items of a model trial. Leave on out.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  args: z.strictObject({
    participant: idRef(z.string().min(1)),
    model: z.string().trim().min(1).max(80),
    effort: EFFORT.optional(),
    project: idRef(z.string().min(1)),
    ticket: idRef(z.string().min(1)),
    workflow: TriedWorkflowSchema.optional(),
  }),
  reads: args => [
    { subject: PARTICIPANT.id, id: args.participant },
    // ワークルームは参加者のレコードで決まるので、種類で読む
    { subject: WORKROOM.id, where: [], keysOnly: true },
    { subject: TRIAL.id, where: [{ key: "participant", eq: args.participant }] },
    { subject: ANSWER_SHEET.id, where: [] },
  ],
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new trial: leave on out" }
    const read = PARTICIPANT.record.safeParse(ctx.record?.(PARTICIPANT.id, args.participant))
    const workroom = read.success ? read.data.workroom : undefined
    if (!read.success || workroom === undefined) return { declined: "the participant is not in a workroom" }
    if (Object.keys(ctx.records?.[TRIAL.id] ?? {}).length > 0)
      return { declined: "a trial of the participant is running already" }
    // 前の作業の引継ぎが残っていれば、試験の作業と混ざる。ほかの作業の途中なら、試験のチケットは今の作業にならない
    const room = workroomIn({ record: (subject, id) => ctx.record?.(subject, id) }, workroom)
    if (room === NO_RECORD || room.work?.id !== args.ticket)
      return { declined: "the workroom is on other work: start the trial when it has no current work" }
    if (room.handoffTarget) return { declined: "the workroom has a work to hand over: start the trial after that" }
    const trial: Trial = {
      id: ctx.newId(),
      participant: args.participant,
      workroom,
      project: args.project,
      ticket: args.ticket,
      program: aiProgramOf(read.data.ai),
      model: args.model,
      ...(args.effort === undefined ? {} : { effort: args.effort }),
      startedAt: ctx.now,
      earlierSheets: (Object.values(ctx.records?.[ANSWER_SHEET.id] ?? {}) as AnswerSheet[])
        .filter(s => s.workroom === workroom && s.state === "answering")
        .map(s => s.id),
      progress: {},
      ...(args.workflow === undefined ? {} : { workflow: { ...args.workflow, steps: { nudges: [], sheets: [] } } }),
    }
    return { next: trial, result: { trial: trial.id } }
  },
})

export type ArgsOfTrialStart = z.output<typeof TRIAL_START.args>

// 返信の項目の返事を受けるレシーバー: できた時点を残す（答えの正しさは問わない。返し方だけを試す）
export const TRIAL_REPLY = kit.defineAction({
  id: "trial-reply",
  title: "Reply in a model trial",
  aiDescription: "Takes the reply of the AI on trial (only from a reply that came; not done directly).",
  target: TRIAL.id,
  receives: "messages",
  history: false,
  args: z.object({ answer: z.string().trim().min(1).max(200).describe("Your answer") }),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "the trial is over" }
    if (!isAI(ctx.actor) || workroomOfActor(ctx.actor) !== now.workroom)
      return { declined: "only the AI on trial replies" }
    const at = now.progress.reply
    if (at === undefined || at.doneAt !== undefined) return { declined: "the trial is not waiting for a reply" }
    return { next: { ...now, progress: { ...now.progress, reply: { ...at, doneAt: ctx.now } } }, result: {} }
  },
})

export const TRIAL_STEP = kit.defineAction({
  id: "trial-step",
  title: "Record the progress of a model trial",
  aiDescription:
    "Record that an item of the model trial named by on.record was asked, nudged or done, and tell the AI on trial what to do when it is asked or nudged (only the user). Items are asked in order, one after another. told: the AI is told in the same write in another way (a note, a close request). afterCall: the time of the last recorded call when it is asked. running: the model and effort the result is kept for.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  args: z.strictObject({
    item: z.enum(TRIAL_ITEMS),
    step: z.enum(["asked", "nudged", "done"]),
    told: z.literal(true).optional(),
    afterCall: z.string().optional(),
    running: z.strictObject({ model: MODEL, effort: EFFORT.optional() }).optional(),
  }),
  reads: () => [{ subject: WORKROOM.id, where: [] }],
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the trial with on.record" }
    if (now.workflow) return { declined: "it is a trial of a workflow: it has no items" }
    const at = now.progress[args.item]
    const name = workroomNameIn(ctx, now.workroom)
    if (typeof name !== "string") return { declined: "the workroom of the trial is gone" }
    const tell = (text: string) =>
      args.told
        ? {}
        : {
            payloads: [
              {
                to: { workroom: name, participant: now.participant },
                text,
                ...(args.item === "reply" ? { replyReceiver: { receiver: TRIAL_REPLY.id, on: now.id } } : {}),
              },
            ],
          }
    const kept: Trial = { ...now, ...args.running }
    if (args.step === "asked") {
      if (!isNextItem(now.progress, args.item)) return { declined: "it is not the next item" }
      const asked = { askedAt: ctx.now, ...(args.afterCall === undefined ? {} : { afterCall: args.afterCall }) }
      return {
        next: { ...kept, progress: { ...now.progress, [args.item]: asked } },
        result: {},
        ...tell(askText(now, args.item)),
      }
    }
    if (at === undefined) return { declined: "the item was not asked yet" }
    if (at.doneAt !== undefined) return { declined: "the item is done already" }
    if (args.step === "nudged" && at.nudgedAt !== undefined) return { declined: "the item was nudged already" }
    const step = args.step === "nudged" ? { ...at, nudgedAt: ctx.now } : { ...at, doneAt: ctx.now }
    return {
      next: { ...kept, progress: { ...now.progress, [args.item]: step } },
      result: {},
      ...(args.step === "nudged" ? tell(nudgeText(now, args.item)) : {}),
    }
  },
})

export type ArgsOfTrialStep = z.output<typeof TRIAL_STEP.args>

export const WORKFLOW_STEP = kit.defineAction({
  id: "workflow-step",
  title: "Record the progress of a workflow trial",
  aiDescription:
    "Record the progress of the workflow trial named by on.record (only the user): nudged tells the AI on trial to go on, answered records a question sheet the screen answered (question: its text, when it asks about what is not decided), finished records its report. afterCall: the time of the last recorded call when it is nudged. running: the model and effort the result is kept for.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  args: z.strictObject({
    step: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("nudged"), afterCall: z.string().optional() }),
      z.strictObject({
        kind: z.literal("answered"),
        sheet: idRef(z.string()),
        question: ASKED.shape.question.optional(),
      }),
      FINISHED.omit({ at: true }).extend({ kind: z.literal("finished") }),
    ]),
    running: z.strictObject({ model: MODEL, effort: EFFORT.optional() }),
  }),
  reads: () => [{ subject: WORKROOM.id, where: [] }],
  run: (now, { step: given, running }, ctx) => {
    if (now === NO_RECORD) return { declined: "name the trial with on.record" }
    if (!now.workflow) return { declined: "it is not a trial of a workflow" }
    const { steps } = now.workflow
    if (steps.finished) return { declined: "the work is finished already" }
    const next = stepped(steps, given, ctx.now)
    const name = workroomNameIn(ctx, now.workroom)
    if (typeof name !== "string") return { declined: "the workroom of the trial is gone" }
    return {
      next: { ...now, ...running, workflow: { ...now.workflow, steps: next } },
      result: {},
      ...(given.kind === "nudged"
        ? { payloads: [{ to: { workroom: name, participant: now.participant }, text: WORKFLOW_NUDGE_TEXT }] }
        : {}),
    }
  },
})
export type ArgsOfWorkflowStep = z.output<typeof WORKFLOW_STEP.args>

// 進み steps に、時点 at の 1 歩を足した物（決まっていない事は、初めて聞いた時だけを残す）
function stepped(steps: WorkflowSteps, given: ArgsOfWorkflowStep["step"], at: string): WorkflowSteps {
  switch (given.kind) {
    case "nudged": {
      const { kind: _, ...nudge } = given
      return { ...steps, nudges: [...steps.nudges, { ...nudge, at }] }
    }
    case "answered": {
      const { sheet, question } = given
      return {
        ...steps,
        sheets: [...steps.sheets, sheet],
        ...(steps.asked === undefined && question !== undefined ? { asked: { at, question } } : {}),
      }
    }
    case "finished": {
      const { kind: _, ...finished } = given
      return { ...steps, finished: { ...finished, at } }
    }
  }
}

const EndArgsSchema = z.strictObject({
  refusals: RefusalsSchema,
  interrupted: z.enum(INTERRUPTIONS).optional(),
  clear: z.literal(true).optional(),
  received: WorkflowRunSchema.shape.received.optional(),
})
export type ArgsOfTrialEnd = z.output<typeof EndArgsSchema>

export const TRIAL_END = kit.defineAction({
  id: "trial-end",
  title: "End a model trial",
  aiDescription:
    "End the model trial named by on.record and keep its result (only the user). interrupted: why it ended without a score. clear: ask the AI on trial to have its conversation cleared. received: in a trial of a workflow, whether the AI read the ticket before it worked.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  writes: [RESULT.id, WORKFLOW_RESULT.id],
  args: EndArgsSchema,
  reads: () => [
    { subject: RESULT.id, where: [] },
    { subject: WORKFLOW_RESULT.id, where: [] },
    { subject: PROJECT, where: [], keysOnly: true },
    { subject: WORKROOM.id, where: [] },
  ],
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the trial with on.record" }
    const kept = now.workflow ? workflowResult(now, now.workflow, args, ctx) : modelResult(now, args, ctx)
    const name = workroomNameIn(ctx, now.workroom)
    return {
      next: REMOVED,
      ...kept,
      // AI がもう居なければ、送らずに終える
      ...(args.clear && typeof name === "string"
        ? {
            payloads: [
              {
                to: { workroom: name, participant: now.participant },
                text: CLEAR_TEXT,
                noRecipient: "skip" as const,
              },
            ],
          }
        : {}),
    }
  },
})

type EndContext = Pick<ActionContext, "records" | "keys" | "newId" | "now">

// 種類 subject の、読んだレコードのうち形の合う物
const readAll = <T>(ctx: EndContext, subject: { id: string; record: z.ZodType<T> }): T[] =>
  Object.values(ctx.records?.[subject.id] ?? {}).flatMap(r => {
    const read = subject.record.safeParse(r)
    return read.success ? [read.data] : []
  })

const sameRunning = (a: Pick<Trial, "program" | "model" | "effort">, b: Pick<Trial, "program" | "model" | "effort">) =>
  a.program === b.program && a.model === b.model && a.effort === b.effort

const whoOf = (trial: Trial) => ({
  program: trial.program,
  model: trial.model,
  ...(trial.effort === undefined ? {} : { effort: trial.effort }),
})

// モデル試験 trial の結果に、この回を足した書き込み
function modelResult(trial: Trial, args: ArgsOfTrialEnd, ctx: EndContext) {
  const run: TrialRun = {
    startedAt: trial.startedAt,
    endedAt: ctx.now,
    progress: trial.progress,
    refusals: args.refusals,
    ...(args.interrupted === undefined ? {} : { interrupted: args.interrupted }),
  }
  const before = readAll(ctx, RESULT).find(r => sameRunning(r, trial))
  const record: TrialResult = {
    id: before?.id ?? ctx.newId(),
    ...whoOf(trial),
    runs: [run, ...(before?.runs ?? [])].slice(0, RUNS_MAX),
  }
  return { others: [{ subject: RESULT.id, id: record.id, record }], result: { result: record.id } }
}

interface KeptResult {
  readonly others?: { subject: typeof WORKFLOW_RESULT.id; id: string; record: WorkflowResult }[]
  readonly result: { result?: string }
}

// ワークフローの試験 trial の結果に、この回を足した書き込み（試験の間に元のプロジェクトが消えたら、残さない）
function workflowResult(
  trial: Trial,
  { project, text, scenes, conditions, steps }: NonNullable<Trial["workflow"]>,
  args: ArgsOfTrialEnd,
  ctx: EndContext,
): KeptResult {
  if (!(project in (ctx.keys?.[PROJECT] ?? {}))) return { result: {} }
  const run: WorkflowRun = {
    startedAt: trial.startedAt,
    endedAt: ctx.now,
    scenes,
    conditions,
    steps,
    received: args.received ?? "not-before",
    ...(args.interrupted === undefined ? {} : { interrupted: args.interrupted }),
  }
  const before = readAll(ctx, WORKFLOW_RESULT).find(
    r => r.project === project && r.text === text && sameRunning(r, trial),
  )
  const record: WorkflowResult = {
    id: before?.id ?? ctx.newId(),
    project,
    ...whoOf(trial),
    text,
    runs: [run, ...(before?.runs ?? [])].slice(0, RUNS_MAX),
  }
  return { others: [{ subject: WORKFLOW_RESULT.id, id: record.id, record }], result: { result: record.id } }
}
