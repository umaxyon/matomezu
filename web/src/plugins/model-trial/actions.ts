// モデル試験を始める・進みを記録する・終えるアクション（利用者だけ。行うのは、試験を進める窓）。画面の履歴には入れない
import { z } from "zod"
import { idRef, isAI, NO_RECORD, REMOVED, workroomOfActor } from "../../plugin-api"
import { ANSWER_SHEET, type AnswerSheet, aiProgramOf, PARTICIPANT, WORKROOM, workroomIn, workroomNameIn } from "../base"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { askText, CLEAR_TEXT, nudgeText } from "./tasks"
import {
  EFFORT,
  INTERRUPTIONS,
  isNextItem,
  MODEL,
  RESULT,
  RefusalsSchema,
  RUNS_MAX,
  TRIAL,
  type Trial,
  type TrialResult,
  type TrialRun,
} from "./trial"

export const TRIAL_START = kit.defineAction({
  id: "trial-start",
  title: "Start a model trial",
  aiDescription:
    "Start a model trial for a participant that is in a workroom (only the user). project is the project of the trial and ticket its ticket, which is the current work of the workroom already. Refused when the workroom has a work to hand over, or a trial of the participant is running. Leave on out.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  args: z.strictObject({
    participant: idRef(z.string().min(1)),
    model: z.string().trim().min(1).max(80),
    effort: EFFORT.optional(),
    project: idRef(z.string().min(1)),
    ticket: idRef(z.string().min(1)),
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

export const TRIAL_END = kit.defineAction({
  id: "trial-end",
  title: "End a model trial",
  aiDescription:
    "End the model trial named by on.record and keep its result (only the user). interrupted: why it ended without a score. clear: ask the AI on trial to have its conversation cleared.",
  target: TRIAL.id,
  userOnly: true,
  history: false,
  writes: [RESULT.id],
  args: z.strictObject({
    refusals: RefusalsSchema,
    interrupted: z.enum(INTERRUPTIONS).optional(),
    clear: z.literal(true).optional(),
  }),
  reads: () => [
    { subject: RESULT.id, where: [] },
    { subject: WORKROOM.id, where: [] },
  ],
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the trial with on.record" }
    const run: TrialRun = {
      startedAt: now.startedAt,
      endedAt: ctx.now,
      progress: now.progress,
      refusals: args.refusals,
      ...(args.interrupted === undefined ? {} : { interrupted: args.interrupted }),
    }
    const before = Object.values(ctx.records?.[RESULT.id] ?? {})
      .flatMap(r => {
        const read = RESULT.record.safeParse(r)
        return read.success ? [read.data] : []
      })
      .find(r => r.program === now.program && r.model === now.model && r.effort === now.effort)
    const result: TrialResult = {
      id: before?.id ?? ctx.newId(),
      program: now.program,
      model: now.model,
      ...(now.effort === undefined ? {} : { effort: now.effort }),
      runs: [run, ...(before?.runs ?? [])].slice(0, RUNS_MAX),
    }
    const name = workroomNameIn(ctx, now.workroom)
    return {
      next: REMOVED,
      others: [{ subject: RESULT.id, id: result.id, record: result }],
      result: { result: result.id },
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
export type ArgsOfTrialEnd = z.output<typeof TRIAL_END.args>
