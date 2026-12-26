// 参加者が入るまでのアクション: 要求・頼み直し・受け入れ・断り・キャンセル・外す
// （要求する participant-request は AI も行え、ほかは利用者だけ。断りとキャンセルは AI への知らせが違う）

import { z } from "zod"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { AcceptArgName, JoinArgName } from "../../../core/participant"
import { parsedRecord } from "../../../core/record-source"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import type { Participant } from "."
import { lacksAdmin } from "./admin-actions"
import { ADMIN_MARK, autoAdminMark, READS_ADMIN } from "./admin-mark"
import { ADE_WORKSPACE, ADE_WORKSPACE_MAX, AI_UI } from "./ai-ui"
import { PARTICIPANT, readsParticipantsIn } from "./participant-subject"
import { READS_WORKROOM_KEYS, WORKROOM, WORKROOM_NAME_MAX } from "./workroom"
import { leaving, NAME, NEW_WORKROOM, newWorkroom, OCCUPANT } from "./workroom-args"

// 受け入れていない要求の、いちばん多い数。超えたら、要求を断る
const PARTICIPANTS_LIMIT = 100
// 要求が添えるモデルの名前の、いちばん長い長さ（JavaScript の文字列の長さ）。MCP（internal/mcp/tools_workrooms.go）は、
// AI のプログラムが知らせた名前がこれを超えれば、AI が書いた名前を使う
const MODEL_NAME_MAX = 80

// 参加の要求の引数（頼み直しを書くアクションも、link を省けるほかは同じ物を受ける）
// 常駐が渡す引数の名前（core の JOIN_ARG_NAMES）を、過不足なく受ける
const REQUEST_ARGS = z.strictObject({
  ai: z.string().trim().min(1).max(40),
  model: z.string().trim().min(1).max(MODEL_NAME_MAX),
  env: z.string().trim().min(1).max(80),
  sessionName: z.string().trim().max(120).optional(),
  link: z.string().trim().min(1).max(80),
  adeWorkspace: ADE_WORKSPACE.optional(),
  aiUi: AI_UI.optional(),
  wantedName: NAME.optional(),
} satisfies Record<JoinArgName, z.ZodType>)

export const PARTICIPANT_REQUEST = kit.defineAction({
  id: "participant-request",
  aiDescription: `Ask to join the user's workroom as a participant. ai (your AI name, such as claude or codex), model, env (the environment name) and link (a one-time uuid you made for this session) are required; sessionName (the name of the original session) is optional; adeWorkspace (the name of the ADE workspace the session runs in, up to ${ADE_WORKSPACE_MAX} characters; the host fills it, so leave it out) is optional; aiUi (where the user talks with the session, such as terminal or desktop; the host fills it, so leave it out) is optional; wantedName (a workroom name to start with, up to ${WORKROOM_NAME_MAX} characters) is optional. The participant waits as requested until the user accepts it on the screen. Refused when a participant has the link already, or when too many requests wait. Returns the participant's id.`,
  title: "Request to participate",
  target: PARTICIPANT.id,
  // 同じ join の link の参加者と、要求中の参加者の、索引キーだけ
  reads: args => [
    { subject: PARTICIPANT.id, where: [{ key: "link", eq: args.link }], keysOnly: true },
    { subject: PARTICIPANT.id, where: [{ key: "state", eq: "requested" }], keysOnly: true },
  ],
  runsWhenAIJoins: "make-participant",
  args: REQUEST_ARGS,
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new participant: leave on out" }
    const all = indexKeyRowsIn(ctx, PARTICIPANT.id)
    if (all.some(p => p.keys.link === args.link)) return { declined: "a participant has the link already" }
    if (all.filter(p => p.keys.state === "requested").length >= PARTICIPANTS_LIMIT)
      return { declined: "too many requests are waiting for the user" }
    const requested: Participant = {
      id: ctx.newId(),
      state: "requested",
      ai: args.ai,
      model: args.model,
      env: args.env,
      sessionName: args.sessionName ?? "",
      link: args.link,
      ...(args.wantedName ? { wantedName: args.wantedName } : {}),
      ...(args.adeWorkspace ? { adeWorkspace: args.adeWorkspace } : {}),
      ...(args.aiUi ? { aiUi: args.aiUi } : {}),
      requestedAt: ctx.now,
    }
    return { next: requested, result: { participant: requested.id } }
  },
})

// 頼み直し: 受け入れ済みの参加者が参加を頼み直したとき（同じ会話を別の端末や Desktop で続けたときなど）に、常駐が利用者として、その参加者のレコードに行う。
// 引数は参加の要求と同じで、環境・セッション名・AI の UI を、届いた物に書き換える（セッション名と AI の UI は、届かなければ前の物を残す）。ほかは変えない
export const PARTICIPANT_REJOIN = kit.defineAction({
  id: "participant-rejoin",
  aiDescription:
    "Write what an accepted participant told when it asked to join again: env, sessionName and aiUi (sessionName and aiUi stay as they were when left out). The host does it as the user when the participant asks to join again.",
  title: "Write a rejoin",
  target: PARTICIPANT.id,
  runsWhenAIJoins: "rejoin-participant",
  userOnly: true,
  args: REQUEST_ARGS.partial({ link: true }), // 参加の id で頼み直したときは link が無いことがある
  run: (now, args) => {
    if (now === NO_RECORD || now.state === "requested")
      return {
        declined:
          now === NO_RECORD
            ? "name the joined participant with on.record"
            : `the participant ${idInText(now.id)} is requested, not joined: only a joined participant rejoins`,
      }
    const next: Participant = {
      ...now,
      env: args.env,
      ...(args.sessionName ? { sessionName: args.sessionName } : {}),
      ...(args.aiUi ? { aiUi: args.aiUi } : {}),
    }
    return { next, result: {} }
  },
})

export const PARTICIPANT_ACCEPT = kit.defineAction({
  id: "participant-accept",
  aiDescription: `Accept the requested participant named by on.record (only the user), in one transaction. It goes into a workroom: either args.workroom (a workroom that is there; args.occupant, the id of the participant in it, is removed first) or args.newWorkroom (name up to ${WORKROOM_NAME_MAX} characters not repeated, bird, palette: a new workroom is made; args.discarding {workroom, occupant?} removes that workroom and its participant first, so the new name may be the same). When there is no administrator (no mark, or the mark points at no workroom), the workroom it goes into gets the administrator's mark; a mark set to none stays. Refused unless the participant is requested, the workroom is there and no participant other than the given occupant is in it; nothing changes then. Returns the workroom's id.`,
  title: "Accept a participant",
  target: PARTICIPANT.id,
  writes: [WORKROOM.id, ADMIN_MARK.id],
  // 全部のワークルームの索引キー（名前の重なりと、管理者の印の指す先）・管理者の印・入るワークルームか捨てるワークルームと、そこに入っている参加者の索引キー
  reads: args => {
    const into =
      "newWorkroom" in args
        ? args.discarding === undefined
          ? []
          : [{ subject: WORKROOM.id, id: args.discarding.workroom }, readsParticipantsIn(args.discarding.workroom)]
        : [{ subject: WORKROOM.id, id: args.workroom }, readsParticipantsIn(args.workroom)]
    return [READS_WORKROOM_KEYS, READS_ADMIN, ...into]
  },
  userOnly: true,
  runsWhenAIJoins: "accept-participant",
  args: z.union([
    // 常駐が開発用の再参加の承認で渡す形（core の ACCEPT_ARG_NAMES）
    z.strictObject({ workroom: idRef(z.string().min(1)), occupant: OCCUPANT } satisfies Record<
      AcceptArgName,
      z.ZodType
    >),
    z.strictObject({
      newWorkroom: NEW_WORKROOM,
      discarding: z.strictObject({ workroom: idRef(z.string().min(1)), occupant: OCCUPANT }).optional(),
    }),
  ]),
  run: (now, args, ctx) => {
    if (now === NO_RECORD || now.state !== "requested")
      return {
        declined:
          now === NO_RECORD
            ? "name the requested participant to accept with on.record"
            : `the participant ${idInText(now.id)} has joined already: only a requested participant is accepted`,
      }
    const { wantedName: _, adeWorkspace: _o, ...rest } = now
    const joined = (workroom: string): Participant => ({ ...rest, state: "joined", workroom, joinedAt: ctx.now })
    // 管理者がいなければ、入れたワークルームに管理者の印を付ける
    const admin = (workroom: string, gone: string | undefined) =>
      lacksAdmin(ctx, gone) ? [autoAdminMark(workroom)] : []
    if (!("newWorkroom" in args)) {
      const entered = ctx.records?.[WORKROOM.id]?.[args.workroom]
      if (entered === undefined) return { declined: "the workroom is not there" }
      const out = leaving(ctx, args.workroom, args.occupant)
      if (out === null) return { declined: "a participant is in the workroom already" }
      // 入った参加者は前の作業を知らないので、引継ぎ対象チケットを外す（前の作業の事を書けるのは、その作業をしていた会話だけ）
      const room = parsedRecord(WORKROOM, entered)
      const forgot =
        room !== NO_RECORD && room.handoffTarget
          ? (({ handoffTarget: _, afterSwitch: _then, ...kept }) => [
              { subject: WORKROOM.id, id: args.workroom, record: kept },
            ])(room)
          : []
      return {
        next: joined(args.workroom),
        others: [...out.map(id => ({ id, record: REMOVED })), ...forgot, ...admin(args.workroom, undefined)],
        result: { workroom: args.workroom },
      }
    }
    const discarding = args.discarding
    if (discarding !== undefined && ctx.records?.[WORKROOM.id]?.[discarding.workroom] === undefined)
      return { declined: "the workroom to discard is not there" }
    const gone = discarding === undefined ? [] : leaving(ctx, discarding.workroom, discarding.occupant)
    if (gone === null) return { declined: "a participant is in the workroom to discard" }
    // 同じ名前は、捨てるワークルームだけが持っていてよい
    if (
      indexKeyRowsIn(ctx, WORKROOM.id).some(w => w.keys.name === args.newWorkroom.name && w.id !== discarding?.workroom)
    )
      return { declined: `a workroom named ${args.newWorkroom.name} already exists` }
    const room = newWorkroom(ctx, args.newWorkroom)
    return {
      next: joined(room.id),
      others: [
        { subject: WORKROOM.id, id: room.id, record: room },
        ...(discarding === undefined ? [] : [{ subject: WORKROOM.id, id: discarding.workroom, record: REMOVED }]),
        ...gone.map(id => ({ id, record: REMOVED })),
        ...admin(room.id, discarding?.workroom),
      ],
      result: { workroom: room.id },
    }
  },
})

// 断り・キャンセルの中身: 要求中の参加者だけを消す（痕跡は残さない）。どちらで終えたかは、常駐がアクションの役で見分ける
const dropRequested = (now: Participant | "none") =>
  now === NO_RECORD
    ? { declined: "name the requested participant with on.record" }
    : now.state !== "requested"
      ? {
          declined: `the participant ${idInText(now.id)} has joined already: remove it with participant-remove`,
        }
      : { next: REMOVED, result: {} }

export const PARTICIPANT_DECLINE = kit.defineAction({
  id: "participant-decline",
  aiDescription:
    "Decline the requested participant named by on.record and remove it (only the user). Refused unless it is requested.",
  title: "Decline a participant",
  target: PARTICIPANT.id,
  userOnly: true,
  args: z.strictObject({}),
  run: dropRequested,
})

export const PARTICIPANT_CANCEL = kit.defineAction({
  id: "participant-cancel",
  aiDescription:
    "Cancel the requested participant named by on.record and remove it (only the user). Unlike declining, the AI is told it may ask again when the user asks. Refused unless it is requested.",
  title: "Cancel a join request",
  target: PARTICIPANT.id,
  userOnly: true,
  cancelsJoinRequest: true,
  args: z.strictObject({}),
  run: dropRequested,
})

export const PARTICIPANT_REMOVE = kit.defineAction({
  id: "participant-remove",
  aiDescription:
    "Remove the participant named by on.record (only the user): a joined one leaves its workroom (the workroom stays, empty), and a requested one is dropped (matomezu does this when the session of an AI ended).",
  title: "Remove a participant",
  target: PARTICIPANT.id,
  userOnly: true,
  runsWhenAIEnds: true,
  args: z.strictObject({}),
  run: now =>
    now === NO_RECORD ? { declined: "name the participant to remove with on.record" } : { next: REMOVED, result: {} },
})

// 常駐に参加後に届いたモデル名。最初に参加を頼んだときの model は残す。
export const PARTICIPANT_MODEL = kit.defineAction({
  id: "participant-model",
  title: "Model",
  aiDescription: "Record a model reported for a joined participant by its hook or MCP client (user only).",
  target: PARTICIPANT.id,
  runsWhenAIJoins: "remember-model",
  userOnly: true,
  args: z.strictObject({ model: z.string().trim().min(1) }),
  run: (now, { model }) => {
    if (now === NO_RECORD || now.state !== "joined") return { declined: "the participant is not joined" }
    return { next: now.reportedModel === model ? now : { ...now, reportedModel: model }, result: {} }
  },
})
