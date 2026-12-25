// 試験の頼みのアクション: 頼む（AI）・断る・返りを待つのをやめる・ペアリングしたホストへ送る（利用者）と、そのホストとの間のレシーバー。
// 行き: trial-request-send → 相手の arrived-trial-receive。返り: arrived-trial-return か trial-end → 頼んだホストの trial-request-returned
import { z } from "zod"
import {
  type ActionContext,
  idInText,
  idRef,
  isPairedHost,
  NO_RECORD,
  NO_WORKROOM,
  REMOVED,
  UNDELIVERED_ARGS,
  workroomOfActor,
} from "../../plugin-api"
import { jsonOver } from "../../plugin-api/builtin"
import { MAIL, mailAdded, mailNumbered, readsMailSender, WORKROOM } from "../base"
import { kit } from "./kit"
import {
  ALLOW,
  ARRIVED,
  type ArrivedTrial,
  CARRIED_VERSION,
  type Carried,
  CarriedWorkflow,
  envelopeFor,
  hostOfAlias,
  isOver,
  isStartable,
  NAME,
  NOT_READY,
  PAIRED_HOST,
  packed,
  REASON_MAX,
  REQUEST,
  REQUESTS_MAX,
  type Returned,
  ReturnedSchema,
  returnMoveAt,
  stateReturned,
  type TrialRequest,
} from "./request"
import { mailPropsOf, REQUEST_MAIL } from "./request-mail"
import { recordsOf, WORKFLOW_RESULT, withWorkflowRun } from "./results"
import { PROJECT, WORKFLOW } from "./trial"
import { TriedWorkflowSchema, triedIn } from "./workflow-part"

const CARRIED_MAX = 48_000 // 運ぶ物の大きさの上限（JSON の UTF-8 のバイト数。封筒の上限 64KB に収める）
const ARRIVED_MAX = 10 // 1 度に持つ、届いた試験の数

export const TRIAL_REQUEST_ASK = kit.defineAction({
  id: "trial-request-ask",
  title: "Ask for a trial",
  aiDescription: `Ask the user to start a trial, which gives a score for how well the model of an AI works with matomezu (a model trial), or, with project, how well it follows the workflow of that project (a workflow trial). workroom is the name of the workroom of the AI to try; it may be yours. host: the alias of a paired host (see list_workrooms), when the AI is there: when the user starts it here, that host runs it. reason: one or two lines for the user, in the user's language. The AI to try must have no current work when the trial starts, uses its usage limit for a few minutes, and has its conversation cleared at the end (not when it is you). It does not start until the user starts it from the mail this sends. Do not wait: go on with your work, or end your turn; you are told how it went, and read the result with read_records (kind ${REQUEST.id}). Refused when the same trial is asked for already and is not over. Returns {request}.`,
  target: REQUEST.id,
  writes: [MAIL.id],
  reads: (args, actor) => [
    ...readsMailSender(actor),
    { subject: WORKROOM.id, where: [] },
    { subject: REQUEST.id, where: [] },
    ...(args.host === undefined ? [] : [{ subject: PAIRED_HOST, where: [] } as const]),
    ...(args.project === undefined ? [] : [{ subject: PROJECT, id: args.project } as const]),
  ],
  args: z.strictObject({
    workroom: NAME,
    host: NAME.optional(),
    project: idRef(z.string().min(1)).optional(),
    reason: z.string().trim().min(1).max(REASON_MAX),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this asks for a new trial: leave on out" }
    const rooms = recordsOf(ctx, WORKROOM)
    const asker = rooms.find(r => r.id === workroomOfActor(ctx.actor))
    if (workroomOfActor(ctx.actor) === NO_WORKROOM || !asker)
      return { declined: "only an AI in a workroom asks for a trial" }
    if (args.project !== undefined && ctx.record?.(PROJECT, args.project) === NO_RECORD)
      return { declined: "there is no such project on this host" }
    const room = args.host === undefined ? rooms.find(r => r.name === args.workroom) : undefined
    if (args.host === undefined && !room)
      return {
        declined:
          "there is no workroom of that name on this host (see list_workrooms; give host for one on a paired host)",
      }
    const paired = Object.values(ctx.records?.[PAIRED_HOST] ?? {}) as {
      hostId: string
      name: string
      userName: string
    }[]
    const host = args.host === undefined ? undefined : hostOfAlias(args.host, paired)
    if (args.host !== undefined && !host)
      return { declined: "there is no paired host of that alias: give it whole, as list_workrooms shows it" }
    const target = room
      ? { name: room.name, workroom: room.id }
      : { name: args.workroom, host: args.host ?? "", hostId: host?.hostId ?? "" }
    const requests = recordsOf(ctx, REQUEST)
    const same = requests.find(
      r => !isOver(r) && r.project === args.project && JSON.stringify(r.target) === JSON.stringify(target),
    )
    if (same) return { declined: `this trial is asked for already (${idInText(same.id)}) and is not over` }
    const next: TrialRequest = {
      id: ctx.newId(),
      workroom: asker.id,
      asker: asker.name,
      reason: args.reason,
      target,
      ...(args.project === undefined ? {} : { project: args.project }),
      askedAt: ctx.now,
      state: { kind: "asked" },
    }
    const added = mailAdded(mailNumbered(ctx), {
      mail: REQUEST_MAIL.id,
      from: asker.name,
      sentAt: ctx.now,
      props: mailPropsOf(next),
    })
    if ("declined" in added) return added
    const gone = requests
      .filter(isOver)
      .sort((a, b) => a.askedAt.localeCompare(b.askedAt))
      .slice(0, Math.max(0, requests.length + 1 - REQUESTS_MAX))
    return {
      next,
      others: [
        { subject: MAIL.id, id: added.next.id, record: added.next },
        ...gone.map(r => ({ subject: REQUEST.id, id: r.id, record: REMOVED })),
      ],
      result: { request: next.id },
    }
  },
})

const NO_REQUEST = { declined: "name the trial request with on.record" }

export const TRIAL_REQUEST_DECLINE = kit.defineAction({
  id: "trial-request-decline",
  title: "Decline a trial",
  aiDescription: "Decline the trial request named by on.record (only the user).",
  target: REQUEST.id,
  userOnly: true,
  history: false,
  args: z.strictObject({ reason: z.string().trim().min(1).max(REASON_MAX).optional() }),
  run: (now, { reason }, ctx) => {
    if (now === NO_RECORD) return NO_REQUEST
    if (!isStartable(now)) return { declined: "the trial was started or closed already" }
    const state = { kind: "closed" as const, at: ctx.now, how: "declined" as const, ...(reason ? { reason } : {}) }
    return { next: { ...now, state }, result: {} }
  },
})

export const TRIAL_REQUEST_GIVE_UP = kit.defineAction({
  id: "trial-request-give-up",
  title: "Stop waiting for a trial",
  aiDescription:
    "Stop waiting for the result of the trial request named by on.record, which was sent to a paired host (only the user). A result that comes later is refused.",
  target: REQUEST.id,
  userOnly: true,
  history: false,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return NO_REQUEST
    if (now.state.kind !== "started" || !now.state.sent) return { declined: "the trial is not on a paired host" }
    return { next: { ...now, state: { kind: "closed", at: ctx.now, how: "given-up" } }, result: {} }
  },
})

export const ARRIVED_RECEIVE = kit.defineAction({
  id: "arrived-trial-receive",
  title: "Receive a trial",
  aiDescription:
    "Takes a trial that the user of a paired host started (only from a payload that came; not done directly).",
  target: ARRIVED.id,
  receives: "messages",
  reads: (_args, actor) => [
    { subject: PAIRED_HOST, where: [{ key: "hostId", eq: isPairedHost(actor) ? actor.hostId : "" }] },
    { subject: ALLOW.id, where: [] },
    { subject: ARRIVED.id, where: [] },
  ],
  args: z.strictObject({ request: z.string().min(1), asker: NAME, target: NAME, workflow: CarriedWorkflow.optional() }),
  run: (now, args, ctx) => {
    const { received } = ctx
    if (now !== NO_RECORD || !isPairedHost(ctx.actor) || received?.from.kind !== "user")
      return { declined: "expected a trial that the user of a paired host started" }
    const [pairedHost] = Object.keys(ctx.records?.[PAIRED_HOST] ?? {})
    if (pairedHost === undefined || !(pairedHost in (ctx.records?.[ALLOW.id] ?? {})))
      return { declined: "the user of this host does not allow trials from that host" }
    if (Object.keys(ctx.records?.[ARRIVED.id] ?? {}).length >= ARRIVED_MAX)
      return { declined: "too many trials wait on this host" }
    const next: ArrivedTrial = {
      id: ctx.newId(),
      pairedHost,
      hostId: ctx.actor.hostId,
      envelope: received.envelope,
      ...args,
      arrivedAt: ctx.now,
      state: { kind: "waiting" },
    }
    return { next, result: {} }
  },
})

export const TRIAL_REQUEST_UNDELIVERED = kit.defineAction({
  id: "trial-request-undelivered",
  title: "Trial not delivered",
  aiDescription: "Records that a trial did not reach the paired host (only from an undelivered result).",
  target: REQUEST.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, { envelope, reason }, ctx) => {
    if (now === NO_RECORD) return NO_REQUEST
    const { state } = now
    if (state.kind !== "started" || state.sent?.envelope !== envelope)
      return { declined: "the request does not wait for this payload" }
    return { next: { ...now, state: { kind: "not-started", at: ctx.now, why: reason, sent: state.sent } }, result: {} }
  },
})

const SettingsSchema = z.looseObject({ prompts: z.array(z.looseObject({ git: z.string().optional() })) })
// 運ぶ設定: 写した先は Git を使わないので、ほかの Git の選択の文は除く
function settingsToCarry(record: unknown): Record<string, unknown> {
  const read = SettingsSchema.safeParse(record).data
  if (!read) return { git: "none", off: [], prompts: [] }
  const { id: _, source: __, ...settings } = read
  return { ...settings, git: "none", prompts: read.prompts.filter(p => p.git === undefined || p.git === "none") }
}

export const TRIAL_REQUEST_SEND = kit.defineAction({
  id: "trial-request-send",
  title: "Start a trial on a paired host",
  aiDescription:
    "Start the trial request named by on.record on the paired host where its AI is (only the user). workflow, for a workflow trial: its project and the conditions the report must meet.",
  target: REQUEST.id,
  userOnly: true,
  history: false,
  reads: args => [
    { subject: PAIRED_HOST, where: [] },
    ...(args.workflow ? [{ subject: WORKFLOW, id: args.workflow.project } as const] : []),
  ],
  args: z.strictObject({
    workflow: TriedWorkflowSchema.pick({ project: true, conditions: true }).optional(),
  }),
  run: (now, { workflow }, ctx) => {
    if (now === NO_RECORD) return NO_REQUEST
    if (!isStartable(now)) return { declined: "the trial was started or closed already" }
    if (!("host" in now.target)) return { declined: "the AI to try is on this host" }
    const { hostId } = now.target
    const paired = Object.values(ctx.records?.[PAIRED_HOST] ?? {}) as { hostId: string }[]
    if (!paired.some(p => p.hostId === hostId)) return { declined: "that host is not paired with this host" }
    if (workflow?.project !== now.project) return { declined: "give the workflow of the request" }
    let carried: Carried | undefined
    if (workflow) {
      const record = ctx.record?.(WORKFLOW, workflow.project)
      carried = {
        version: CARRIED_VERSION,
        tried: { ...workflow, ...triedIn(record) },
        settings: settingsToCarry(record),
      }
    }
    const args = {
      request: now.id,
      asker: now.asker,
      target: now.target.name,
      ...(carried ? { workflow: carried } : {}),
    }
    if (jsonOver(args, CARRIED_MAX)) return { declined: "the text of the workflow is too long to send to another host" }
    const mark = carried ? JSON.stringify(carried.tried) : ""
    const envelope = envelopeFor(now, hostId, mark, ctx.newId)
    return {
      next: { ...now, state: { kind: "started", at: ctx.now, sent: { hostId, envelope, contents: mark } } },
      result: {},
      payloads: [
        {
          id: envelope,
          to: { hostId, receiver: ARRIVED_RECEIVE.id },
          args,
          undelivered: { receiver: TRIAL_REQUEST_UNDELIVERED.id, on: now.id },
        },
      ],
    }
  },
})

// 頼んだホストの、返りを受けるレシーバー（窓が無い間も受ける留守受けレシーバー）。待っていない返りは断り、相手はそれで返すのをやめる
export const TRIAL_REQUEST_RETURNED = kit.defineAction({
  id: "trial-request-returned",
  title: "Receive the result of a trial",
  aiDescription: "Takes the result of a trial from the paired host that ran it (only from a payload that came).",
  target: REQUEST.id,
  receives: "messages",
  unattended: true,
  writes: [WORKFLOW_RESULT.id],
  reads: () => [
    { subject: WORKFLOW_RESULT.id, where: [] },
    { subject: PROJECT, where: [], keysOnly: true },
  ],
  args: z.strictObject({ envelope: z.string().min(1), returned: ReturnedSchema, text: z.string().min(1).optional() }),
  run: (now, { envelope, returned, text }, ctx) => {
    if (now === NO_RECORD) return NO_REQUEST
    if (!isPairedHost(ctx.actor)) return { declined: "expected the paired host that ran the trial" }
    const state = stateReturned(now, { hostId: ctx.actor.hostId, envelope }, returned, ctx.now)
    if (!state) return { declined: "the request does not wait for this result" }
    if (
      (returned.kind === "workflow") !== (now.project !== undefined) &&
      returned.kind !== "interrupted" &&
      returned.kind !== "not-started"
    )
      return { declined: "it is the result of another kind of trial" }
    const kept =
      returned.kind === "workflow" && now.project !== undefined && text !== undefined
        ? withWorkflowRun(ctx, { ...returned, project: now.project, text })
        : undefined
    return { next: { ...now, state }, ...(kept ? { others: kept.others } : {}), result: {} }
  },
})

export const ARRIVED_UNDELIVERED = kit.defineAction({
  id: "arrived-trial-undelivered",
  title: "Trial result not delivered",
  aiDescription:
    "Records that the result of a trial did not reach the host that asked (only from an undelivered result).",
  target: ARRIVED.id,
  receives: "undelivered",
  args: UNDELIVERED_ARGS,
  run: (now, { reason }) => {
    if (now === NO_RECORD || now.state.kind !== "returning") return { declined: "no result is being returned" }
    // 頼んだホストがもう待っていない（受け終えたか、利用者が待つのをやめた）
    if (reason === "refused") return { next: REMOVED, result: {} }
    return { next: { ...now, state: { ...now.state, failed: true } }, result: {} }
  },
})

// 届いた試験 now を、returned を返している様子にする書き込み（毎回新しい封筒で送る。since は初めに返した時点）
export function returning(now: ArrivedTrial, returned: Returned, ctx: ActionContext, since = ctx.now) {
  const back = packed(returned)
  const record: ArrivedTrial = {
    ...now,
    state: { kind: "returning", returned: back, since, sentAt: ctx.now, failed: false },
  }
  return {
    record,
    payload: {
      id: ctx.newId(),
      to: { hostId: now.hostId, receiver: TRIAL_REQUEST_RETURNED.id, on: now.request },
      args: {
        envelope: now.envelope,
        returned: back,
        ...(now.workflow ? { text: now.workflow.tried.text } : {}),
      },
      undelivered: { receiver: ARRIVED_UNDELIVERED.id, on: now.id },
    },
  }
}

export const ARRIVED_RETURN = kit.defineAction({
  id: "arrived-trial-return",
  title: "Return the result of a trial",
  aiDescription:
    "Done by the user's screen for the arrived trial named by on.record (only the user): with why, tell the host that asked that the trial could not start; without why, return the result once more when it is time, or give up after a day.",
  target: ARRIVED.id,
  userOnly: true,
  history: false,
  args: z.strictObject({ why: z.enum(NOT_READY).optional() }),
  run: (now, { why }, ctx) => {
    if (now === NO_RECORD) return { declined: "name the arrived trial with on.record" }
    if (why !== undefined) {
      if (now.state.kind !== "waiting")
        return { declined: "the trial started already, or its result is being returned" }
      const { record, payload } = returning(now, { kind: "not-started", why }, ctx)
      return { next: record, result: {}, payloads: [payload] }
    }
    if (now.state.kind !== "returning") return { declined: "no result is being returned" }
    const move = returnMoveAt(now.state, ctx.now)
    if (move === "wait") return { declined: "it is not time to return it again" }
    if (move === "give-up") return { next: REMOVED, result: {} }
    const { record, payload } = returning(now, now.state.returned, ctx, now.state.since)
    return { next: record, result: {}, payloads: [payload] }
  },
})

export const ALLOW_SET = kit.defineAction({
  id: "trial-allow-set",
  title: "Change whether trials from a host are allowed",
  aiDescription:
    "Change whether the trials that the user of a paired host starts run on this host without asking each time (only the user). pairedHost: the record of the paired host. To stop allowing, name the record with on.record too.",
  target: ALLOW.id,
  userOnly: true,
  history: false,
  reads: args => [{ subject: PAIRED_HOST, id: args.pairedHost }],
  args: z.strictObject({ pairedHost: idRef(z.string().min(1)), allowed: z.boolean() }),
  run: (now, { pairedHost, allowed }, ctx) => {
    if (!allowed)
      return now === NO_RECORD ? { declined: "trials from that host are not allowed" } : { next: REMOVED, result: {} }
    if (now !== NO_RECORD) return { declined: "trials from that host are allowed already" }
    const host = ctx.record?.(PAIRED_HOST, pairedHost) as { receiverPayloads?: string } | typeof NO_RECORD
    if (host === NO_RECORD) return { declined: "there is no such paired host" }
    if (host.receiverPayloads !== "accepted") return { declined: "allow plugin messages from that host first" }
    return { next: { id: pairedHost, allowedAt: ctx.now }, result: {} }
  },
})
