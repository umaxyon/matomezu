// 試験の頼み（trial-request）: AI が利用者に頼んだ試験と、その成り行き。ペアリングしたホストで行う試験のためには、相手のホストが、
// 届いた試験（arrived-trial。結果を返すまで在る）と、試験の許し（trial-allow。ペアリングしたホストごと。在れば許している）を持つ。
// 点と判定は、どのレコードにも残さず、回から毎回計算する
import { z } from "zod"
import { REMOVED, type SubjectId } from "../../plugin-api"
import { kit } from "./kit"
import { RUN_SHOWN_MEANS, runShown, WORKFLOW_RUN_SHOWN_MEANS, workflowRunShown } from "./shown"
import { EFFORT, INTERRUPTIONS, MODEL, PROJECT, RunSchema, WorkflowRunOf } from "./trial"
import { TriedWorkflowSchema } from "./workflow-part"

export const PAIRED_HOST = "@matomezu/network:paired-host" satisfies SubjectId

export const REQUESTS_MAX = 50 // 残す頼みの数（超えたら、終わった古い物から消す）
export const REASON_MAX = 300
const HOST_ALIAS = /^(.*\S)\s+(\S{4,})$/ // ホストエイリアス: 利用者名@ホスト名と、ホスト id の頭（4 字から）
export const NAME = z.string().trim().min(1).max(200)

// 相手のホストで始められなかった訳: 試験の許しが外れた・作業の途中・引き継ぐ作業が残っている・ほかの試験の途中・その名前の AI が居ない・時間内に始まらなかった・用意が断られた（ワークフローの設定の形が合わないなど）
export const NOT_READY = [
  "not-allowed",
  "working",
  "handing-over",
  "on-trial",
  "no-ai",
  "expired",
  "not-prepared",
] as const
export type NotReady = (typeof NOT_READY)[number]

const WHO = { program: z.string().min(1), model: MODEL, effort: EFFORT.optional() }
// 始まった試験の終わり: 点の付く回か、点を付けずに終わった訳
const OUTCOMES = [
  z.strictObject({ kind: z.literal("model"), ...WHO, run: RunSchema }),
  z.strictObject({ kind: z.literal("workflow"), ...WHO, run: WorkflowRunOf }),
  z.strictObject({ kind: z.literal("interrupted"), why: z.enum(INTERRUPTIONS) }),
] as const
const OutcomeSchema = z.discriminatedUnion("kind", OUTCOMES)
export type Outcome = z.output<typeof OutcomeSchema>
// 相手のホストから返る物: 試験の終わりか、始められなかった訳
export const ReturnedSchema = z.discriminatedUnion("kind", [
  ...OUTCOMES,
  z.strictObject({ kind: z.literal("not-started"), why: z.enum(NOT_READY) }),
])
export type Returned = z.output<typeof ReturnedSchema>

// ペアリングしたホストへ送った 1 通: 相手と、封筒の id（返ってきた物が、どの 1 通の答えかも見分ける）と、中身を見分ける値
const SentSchema = z.strictObject({ hostId: z.string().min(1), envelope: z.string().min(1), contents: z.string() })

// 成り行き: 利用者が決めていない・始めた・始められなかった（もう一度始められる）・終わった・始まらずに閉じた（断った・返りを待つのをやめた・決める前に郵便が消えた）
const StateSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("asked") }),
  z.strictObject({ kind: z.literal("started"), at: z.string(), sent: SentSchema.optional() }),
  // why は NOT_READY の値か、届かなかった結果の理由
  z.strictObject({ kind: z.literal("not-started"), at: z.string(), why: z.string(), sent: SentSchema.optional() }),
  z.strictObject({ kind: z.literal("ended"), at: z.string(), outcome: OutcomeSchema }),
  z.strictObject({
    kind: z.literal("closed"),
    at: z.string(),
    how: z.enum(["declined", "given-up", "dropped"]),
    reason: z.string().max(REASON_MAX).optional(),
  }),
])

export const REQUEST = kit.defineSubject({
  id: "trial-request",
  title: "Trial request",
  aiDescription: `A trial an AI asked the user to start (with ${kit.name("trial-request-ask")}), and how it went. state.kind: asked (the user has not decided), started, not-started (it could not start: why; the user may start it again), ended (outcome: model or workflow with the run, or interrupted: it ended without a score, with why) or closed (how: declined by the user, given-up: the user stopped waiting for the other host, dropped: its mail was removed before the user decided). In outcome.run of a model trial, ${RUN_SHOWN_MEANS} In outcome.run of a workflow trial, ${WORKFLOW_RUN_SHOWN_MEANS}`,
  record: z.strictObject({
    id: z.string().min(1),
    workroom: z.string().min(1), // 頼んだ AI のワークルーム（成り行きを知らせる先）
    asker: NAME, // 頼んだときの、その名前
    reason: z.string().trim().min(1).max(REASON_MAX),
    // 試す AI: ワークルームの名前と、このホストならその id、ペアリングしたホストなら頼んだときのホストエイリアスとホスト id
    target: z.union([
      z.strictObject({ name: NAME, workroom: z.string().min(1) }),
      z.strictObject({ name: NAME, host: NAME, hostId: z.string().min(1) }),
    ]),
    project: z.string().min(1).optional(), // ワークフローの試験なら、文を試すプロジェクト（モデル試験なら無い）
    askedAt: z.string(),
    state: StateSchema,
  }),
  refers: r => (r.project === undefined ? [] : [{ subject: PROJECT, id: r.project }]),
  keys: { askedAt: { type: "text", of: r => r.askedAt }, state: { type: "text", of: r => r.state.kind } },
  aiBrief: r => `${trialNameOf(r)} for ${targetNameOf(r)}: ${r.state.kind}`,
  aiFull: r => ({
    ...r,
    state:
      r.state.kind === "ended"
        ? { ...r.state, outcome: outcomeShown(r.state.outcome) }
        : "sent" in r.state
          ? { ...r.state, sent: undefined }
          : r.state,
  }),
  aiList: { order: { key: "askedAt", dir: "desc" }, limit: 20 },
  aiRow: r => ({ askedAt: r.askedAt, asker: r.asker }),
})
export type TrialRequest = z.output<typeof REQUEST.record>

export const trialNameOf = (r: { project?: string | undefined }): string =>
  r.project === undefined ? "model trial" : "workflow trial"
export const targetNameOf = ({ target }: { target: { name: string; host?: string } }): string =>
  target.host === undefined ? target.name : `${target.name} on ${target.host}`

// 同じ AI を試す頼みか。ペアリングしたホストはホスト id で見る（ホストエイリアスは書き方が違っても同じホストを指すことがある）
export const isSameTarget = (a: TrialRequest["target"], b: TrialRequest["target"]): boolean =>
  "workroom" in a
    ? "workroom" in b && a.workroom === b.workroom
    : "hostId" in b && a.hostId === b.hostId && a.name === b.name

// ホストエイリアス alias の指すホスト（1 つに決まらなければ undefined）。名前の組み方の正は、常駐の aliasName（internal/server/peer_message.go）。名前も合う物だけ: 利用者は、郵便に出る名前を見て OK を出す
export function hostOfAlias<H extends { hostId: string; name: string; userName: string }>(
  alias: string,
  hosts: readonly H[],
): H | undefined {
  const [, name, head = ""] = HOST_ALIAS.exec(alias.trim()) ?? []
  const found = hosts.filter(
    h => h.hostId.startsWith(head.toLowerCase()) && name === (h.userName === "" ? h.name : `${h.userName}@${h.name}`),
  )
  return found.length === 1 ? found[0] : undefined
}

// AI に見せる、試験の終わり
export const outcomeShown = (o: Outcome) =>
  o.kind === "model"
    ? { ...o, run: runShown(o.run) }
    : o.kind === "workflow"
      ? { ...o, run: workflowRunShown(o.run) }
      : o

// 利用者が始められる頼みか（まだ決めていないか、始められなかった）
export const isStartable = (r: TrialRequest): boolean => r.state.kind === "asked" || r.state.kind === "not-started"
// もう変わらない頼みか
export const isOver = (r: TrialRequest): boolean => r.state.kind === "ended" || r.state.kind === "closed"

// 頼み now が送った 1 通 envelope に、ホスト hostId から returned が返ったあとの成り行き（待っていない物なら undefined。
// 届いたか分からずに「始められなかった」としたあとでも、実際には始まっていることがあるので受ける）
export function stateReturned(
  now: TrialRequest,
  from: { hostId: string; envelope: string },
  returned: Returned,
  at: string,
): TrialRequest["state"] | undefined {
  const { state } = now
  const sent = state.kind === "started" || state.kind === "not-started" ? state.sent : undefined
  if (sent === undefined || sent.hostId !== from.hostId || sent.envelope !== from.envelope) return undefined
  return returned.kind === "not-started"
    ? { kind: "not-started", at, why: returned.why }
    : { kind: "ended", at, outcome: returned }
}

// 送り直しで使う封筒の id: 前の 1 通が届いたか分からず、相手も中身も同じときだけ前の id（相手は同じ id を二度受けない）。ほかは新しい id
export const envelopeFor = (now: TrialRequest, hostId: string, contents: string, fresh: () => string): string => {
  const { state } = now
  return state.kind === "not-started" &&
    state.why === "no-answer" &&
    state.sent?.hostId === hostId &&
    state.sent.contents === contents
    ? state.sent.envelope
    : fresh()
}

// 相手のホストへ運ぶ、試す物。ワークフローの設定 settings の形は、写すときに workflow のアクションが確かめる
// version は設定の形の版で、違えば相手が断る（workflow の設定の形を、前の版で読めない物に変えたら上げる）
export const CARRIED_VERSION = 1
export const CarriedWorkflow = z.strictObject({
  version: z.literal(CARRIED_VERSION),
  tried: TriedWorkflowSchema.extend({ project: z.string().min(1) }), // project は頼んだホストのプロジェクト
  settings: z.record(z.string(), z.unknown()),
})
export type Carried = z.output<typeof CarriedWorkflow>

export const ARRIVED = kit.defineSubject({
  id: "arrived-trial",
  title: "Arrived trial",
  aiDescription: "A trial that the user of a paired host started for an AI of this host, until its result is returned.",
  record: z.strictObject({
    id: z.string().min(1),
    pairedHost: z.string().min(1), // 頼んだホスト（ペアリングしたホストのレコードの id）
    hostId: z.string().min(1),
    request: z.string().min(1), // 相手のホストの、頼みの id
    envelope: z.string().min(1), // 届いた 1 通の id（返すときに添える）
    asker: NAME,
    target: NAME,
    workflow: CarriedWorkflow.optional(),
    arrivedAt: z.string(),
    state: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("waiting") }),
      z.strictObject({ kind: z.literal("on-trial"), trial: z.string().min(1) }),
      // since は初めに返した時点、sentAt は最後に返した時点、failed は最後の 1 通が届かなかったと知らされた
      z.strictObject({
        kind: z.literal("returning"),
        returned: ReturnedSchema,
        since: z.string(),
        sentAt: z.string(),
        failed: z.boolean(),
      }),
    ]),
  }),
  refers: a => [{ subject: PAIRED_HOST, id: a.pairedHost }],
  keys: { pairedHost: { type: "text", of: a => a.pairedHost } },
  boundRecords: [
    { subject: PAIRED_HOST, reads: gone => ({ where: [{ key: "pairedHost", eq: gone }] }), without: () => REMOVED },
  ],
})
export type ArrivedTrial = z.output<typeof ARRIVED.record>

export const ALLOW = kit.defineSubject({
  id: "trial-allow",
  title: "Trials allowed from a host",
  aiDescription:
    "While it is there, the trials that the user of the paired host with the same id started run on this host without asking its user each time. Only the user changes it.",
  record: z.strictObject({ id: z.string().min(1), allowedAt: z.string() }), // id はペアリングしたホストのレコードの id
  refers: a => [{ subject: PAIRED_HOST, id: a.id }],
  boundRecords: [{ subject: PAIRED_HOST, reads: gone => ({ id: gone }), without: () => REMOVED }],
})

export const WAIT_MS = 5 * 60_000 // 届いた試験が始まるのを待つ時間
const AGAIN_MS = 10 * 60_000 // 届かなかったと知らされないまま、もう一度返すまでの時間
const FAILED_AGAIN_MS = 60_000 // 届かなかったと知らされてから、もう一度返すまでの時間
const KEEP_MS = 24 * 60 * 60_000 // 返し続ける時間

// 返している届いた試験 state を、時点 at にどうするか: まだ待つ・もう一度返す・あきらめて消す。
// 届いたことの知らせは無いので、届いていても返し直す（頼みが終わっていれば相手が断り、それで消える）
export function returnMoveAt(
  state: Extract<ArrivedTrial["state"], { kind: "returning" }>,
  at: string,
): "wait" | "again" | "give-up" {
  const now = Date.parse(at)
  if (now - Date.parse(state.since) >= KEEP_MS) return "give-up"
  return now - Date.parse(state.sentAt) >= (state.failed ? FAILED_AGAIN_MS : AGAIN_MS) ? "again" : "wait"
}

// 返すときの、断りの文の字数: 7 項目 × 5 件 × 3 つの文が全部この字数で、どの字も常駐の JSON で 6 バイト（< や &）になっても、封筒の上限 64KB に収まる
const PACKED_TEXT = 90
const PACKED_QUESTION = 500
const cut = (text: string, max: number) => [...text].slice(0, max).join("")

// 1 通に収まるように文を詰めた物。点と印の変わる所（断りの件数・AI の報告と作った物）は詰めない
export function packed(returned: Returned): Returned {
  if (returned.kind === "model") {
    const refusals = Object.fromEntries(
      Object.entries(returned.run.refusals).map(([item, list]) => [
        item,
        list.map(r => ({
          operation: cut(r.operation, PACKED_TEXT),
          ...(r.reason === undefined ? {} : { reason: cut(r.reason, PACKED_TEXT) }),
          ...(r.detail === undefined ? {} : { detail: cut(r.detail, PACKED_TEXT) }),
        })),
      ]),
    )
    return { ...returned, run: { ...returned.run, refusals } }
  }
  if (returned.kind !== "workflow" || returned.run.steps.asked === undefined) return returned
  const { steps } = returned.run
  const asked = { ...returned.run.steps.asked, question: cut(returned.run.steps.asked.question, PACKED_QUESTION) }
  return { ...returned, run: { ...returned.run, steps: { ...steps, asked } } }
}
