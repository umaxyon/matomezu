// モデル試験を始める・進みを記録する・終えるアクション（利用者だけ。行うのは、試験を進める窓）。画面の履歴には入れない
import { z } from "zod"
import { type ActionContext, idRef, isAI, NO_RECORD, REMOVED, type RecordRead, workroomOfActor } from "../../plugin-api"
import { ANSWER_SHEET, type AnswerSheet, aiProgramOf, PARTICIPANT, WORKROOM, workroomIn, workroomNameIn } from "../base"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { ALLOW, ARRIVED, type ArrivedTrial, isStartable, type Outcome, REQUEST, type TrialRequest } from "./request"
import { returning } from "./request-actions"
import { outcomeOf, RESULT, WORKFLOW_RESULT, withModelRun, withWorkflowRun } from "./results"
import { askText, CLEAR_TEXT, nudgeText, WORKFLOW_NUDGE_TEXT } from "./tasks"
import {
  EFFORT,
  INTERRUPTIONS,
  isNextItem,
  MODEL,
  OriginSchema,
  PROJECT,
  RefusalsSchema,
  TRIAL,
  type Trial,
} from "./trial"
import { ASKED, FINISHED, TriedWorkflowSchema, WorkflowRunSchema, type WorkflowSteps } from "./workflow-part"

type Origin = Trial["origin"]
const originReads = (origin: Origin): RecordRead[] =>
  origin === undefined
    ? []
    : origin.kind === "request"
      ? [{ subject: REQUEST.id, id: origin.id }]
      : [
          { subject: ARRIVED.id, id: origin.id },
          // 許しの id は届いた試験の中身で決まるので、種類で読む
          { subject: ALLOW.id, where: [] },
        ]

type StartedFor =
  | { subject: typeof REQUEST.id; id: string; record: TrialRequest }
  | { subject: typeof ARRIVED.id; id: string; record: ArrivedTrial }
// 試験 trial の元になった頼みか届いた試験を、始まった様子にする書き込み（始めてよい様子でなければ断る）
function startedFor(trial: Trial, ctx: ActionContext): { declined: string } | { others: StartedFor[] } {
  if (trial.origin === undefined) return { others: [] }
  const { kind, id } = trial.origin
  if (kind === "request") {
    const request = REQUEST.record.safeParse(ctx.record?.(REQUEST.id, id)).data
    if (!request || !isStartable(request)) return { declined: "the trial request was started or closed already" }
    if (!("workroom" in request.target) || request.target.workroom !== trial.workroom)
      return { declined: "the trial request is for another AI" }
    if (request.project !== trial.workflow?.project) return { declined: "the trial request is for another trial" }
    const state = { kind: "started" as const, at: ctx.now }
    return { others: [{ subject: REQUEST.id, id, record: { ...request, state } }] }
  }
  const arrived = ARRIVED.record.safeParse(ctx.record?.(ARRIVED.id, id)).data
  if (arrived?.state.kind !== "waiting") return { declined: "the arrived trial was started or returned already" }
  if (ctx.record?.(ALLOW.id, arrived.pairedHost) === NO_RECORD)
    return { declined: "the user no longer allows trials from that host" }
  const state = { kind: "on-trial" as const, trial: trial.id }
  return { others: [{ subject: ARRIVED.id, id, record: { ...arrived, state } }] }
}

export const TRIAL_START = kit.defineAction({
  id: "trial-start",
  title: "Start a model trial",
  aiDescription:
    "Start a model trial for a participant that is in a workroom (only the user). project is the project of the trial and ticket its ticket, which is the current work of the workroom already. Refused when the workroom has a work to hand over, or a trial of the participant is running. workflow: what to try of the workflow of a project, instead of the items of a model trial. origin: the trial request, or the arrived trial, it is started for. Leave on out.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  writes: [REQUEST.id, ARRIVED.id],
  args: z.strictObject({
    participant: idRef(z.string().min(1)),
    model: z.string().trim().min(1).max(80),
    effort: EFFORT.optional(),
    project: idRef(z.string().min(1)),
    ticket: idRef(z.string().min(1)),
    workflow: TriedWorkflowSchema.optional(),
    origin: OriginSchema.optional(),
  }),
  reads: args => [
    ...originReads(args.origin),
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
      ...(args.origin === undefined ? {} : { origin: args.origin }),
    }
    const others = startedFor(trial, ctx)
    if ("declined" in others) return others
    return { next: trial, ...others, result: { trial: trial.id } }
  },
})

export type ArgsOfTrialStart = z.output<typeof TRIAL_START.args>

// 返信の項目のリプライを受けるレシーバー: できた時点を残す（答えの正しさは問わない。返し方だけを試す）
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
    "End the model trial named by on.record and keep its result (only the user). interrupted: why it ended without a score; no result is kept then. clear: ask the AI on trial to have its conversation cleared. received: in a trial of a workflow, whether the AI read the ticket before it worked.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  writes: [RESULT.id, WORKFLOW_RESULT.id, REQUEST.id, ARRIVED.id],
  args: EndArgsSchema,
  reads: () => [
    { subject: RESULT.id, where: [] },
    { subject: WORKFLOW_RESULT.id, where: [] },
    { subject: PROJECT, where: [], keysOnly: true },
    { subject: WORKROOM.id, where: [] },
  ],
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the trial with on.record" }
    const outcome = outcomeOf(now, args, ctx.now)
    const kept = keptOf(now, outcome, ctx)
    const back = endedFor(now, outcome, ctx)
    const name = workroomNameIn(ctx, now.workroom)
    // AI がもう居なければ、送らずに終える。試験を頼んだ AI 自身なら、結果の知らせを読めるように、会話を残す
    const clear =
      args.clear && !back.own && typeof name === "string"
        ? [{ to: { workroom: name, participant: now.participant }, text: CLEAR_TEXT, noRecipient: "skip" as const }]
        : []
    const payloads = [...clear, ...back.payloads]
    return {
      next: REMOVED,
      others: [...(kept?.others ?? []), ...back.others],
      result: kept?.result ?? {},
      ...(payloads.length > 0 ? { payloads } : {}),
    }
  },
})

// 結果に残す書き込み（点を付けずに終えた回は残さない。届いたワークフローの試験の結果は、頼んだホストが自分のプロジェクトに残す）
function keptOf(trial: Trial, outcome: Outcome, ctx: ActionContext) {
  if (outcome.kind === "model") return withModelRun(ctx, outcome)
  if (outcome.kind !== "workflow" || !trial.workflow || trial.origin?.kind === "arrived") return undefined
  const { project, text } = trial.workflow
  return withWorkflowRun(ctx, { ...outcome, project, text })
}

// 試験 trial の元になった頼みに終わりを残すか、届いた試験の終わりを頼んだホストへ返す（元がもう無ければ何もしない）。own は、頼んだ AI 自身の試験か
function endedFor(trial: Trial, outcome: Outcome, ctx: ActionContext) {
  const nothing = { own: false, others: [], payloads: [] }
  if (trial.origin === undefined) return nothing
  const { kind, id } = trial.origin
  if (kind === "request") {
    const request = REQUEST.record.safeParse(ctx.record?.(REQUEST.id, id)).data
    if (!request) return nothing
    const record = { ...request, state: { kind: "ended" as const, at: ctx.now, outcome } }
    return { own: request.workroom === trial.workroom, others: [{ subject: REQUEST.id, id, record }], payloads: [] }
  }
  const arrived = ARRIVED.record.safeParse(ctx.record?.(ARRIVED.id, id)).data
  if (!arrived) return nothing
  const { record, payload } = returning(arrived, outcome, ctx)
  return { own: false, others: [{ subject: ARRIVED.id, id, record }], payloads: [payload] }
}
