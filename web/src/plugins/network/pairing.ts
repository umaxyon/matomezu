// ペアリング: ペアリングしたホスト（paired-host）と、このホストに届いた受け入れ待ちのペアリングの頼み（pairing-request）。どちらも常駐が役で引く。
// 頼みは、ほかのホストから届いたときに常駐が載せ（pairing-request-add）、利用者が受け入れる（pairing-accept。頼みを消し、ペアリングしたホストを載せる）か断る
// （pairing-decline。取り下げ・時間切れ・起動し直したときも、常駐がこれで消す）。こちらから頼んで相手が受け入れたら、常駐がペアリングしたホストを載せる（paired-host-add）。
// ペアリングを解くのは paired-host-remove（利用者が解く。相手が解いた・相手がペアリングしていないと答えたときも、常駐がこれで消す）。
// lastConnectedAt（最後に確かめてつながっていた時刻）は、ペアリングしたときに書き、そのあとは常駐が、つながったと確かめたときに書き直す（paired-host-connected-mark）。
// name・userName・avatar（相手が最後に名乗った名前と、相手のアバターのアセットの id。アバターが無ければ持たない）も、常駐が相手から聞いて同じアクションで書き直す。
// avatar が指すアセットはシステムアセット（ペアリングを解けばレコードと一緒に指す物が消え、次の起動で消える）。
// requests（そのホストの AI からの AI 間メッセージを、利用者の頼みとして受けるか）と listed（AI 用ホストリストにそのホストを載せるか）と
// rallyLimit（そのホストから届く AI ラリーの上限。常駐が数えて止める。internal/server/rally.go）と receiverPayloads（そのホストのプラグインメッセージを許可するか）は、利用者だけが替える
// （paired-host-requests-set・paired-host-listed-set・paired-host-rally-limit-set・paired-host-receiver-payloads-set）。
// 相手の身元はホスト id（鍵の印）だけで決まる。名前・利用者名は相手が名乗った物で、つながっている間の今の名前は常駐も持つ
import { z } from "zod"
import {
  type ActionContext,
  NO_RECORD,
  PAIRED_HOST_LISTED,
  PAIRED_HOST_RECEIVER_PAYLOADS,
  PAIRED_HOST_REQUESTS,
  REMOVED,
} from "../../plugin-api"
import { ASSET_ID } from "../base"
import { kit } from "./kit"

const HOST_ID = z.string().regex(/^[0-9a-f]{64}$/)
const NAME = z.string().max(40)
const ADDR = z.string().max(300) // 番地とポート（例 192.168.11.20:7240）
// 相手のアバターを書き直す値: アセットの id か、アバターが無い（空）
const AVATAR = z.union([ASSET_ID, z.literal("")])
const REQUESTS = z.enum(PAIRED_HOST_REQUESTS)
const LISTED = z.enum(PAIRED_HOST_LISTED)
const RECEIVER_PAYLOADS = z.enum(PAIRED_HOST_RECEIVER_PAYLOADS)
// ペアリングしたホストの rallyLimit の既定と範囲: そのホストから届く AI ラリーの上限（向きごとの数の整数）。常駐（internal/server/rally.go）も同じ値で読み、範囲の外は既定として扱う
export const PAIRED_HOST_RALLY_LIMIT = { default: 15, min: 1, max: 50 } as const
// AI ラリーの上限の範囲（PAIRED_HOST_RALLY_LIMIT の min と max）
const RALLY_LIMIT = z.number().int().min(PAIRED_HOST_RALLY_LIMIT.min).max(PAIRED_HOST_RALLY_LIMIT.max)
// rallyLimitOf は、利用者が入れた文字を rallyLimit として読む（範囲の内の整数でなければ null）
export function rallyLimitOf(text: string): number | null {
  const n = RALLY_LIMIT.safeParse(text.trim() === "" ? Number.NaN : Number(text))
  return n.success ? n.data : null
}
// cappedRallyLimitText は、打っている途中の字が上限を超える数なら上限の数の字にする（ほかの字はそのまま）
export function cappedRallyLimitText(text: string): string {
  return Number(text) > PAIRED_HOST_RALLY_LIMIT.max ? String(PAIRED_HOST_RALLY_LIMIT.max) : text
}

export const PAIRED_HOST = kit.defineSubject({
  id: "paired-host",
  title: "pairedHost",
  aiDescription:
    "A host (the matomezu of another machine) this host is paired with: hostId (the fingerprint of its key), name and userName (the host name and user name it gave when matomezu last heard from it), avatar (only when it has one: the asset id of the picture its user chose), addr (the address and port the user typed to reach it, or empty when it was found on the network), pairedAt, lastConnectedAt (when this host last found it connected; matomezu checks the connection when the user opens the other hosts or asks to check, not all the time, so it can be older than the last time they were connected) and requests (how messages from the AIs of that host are taken: ask-user, one does not reach the AI until the user approves it on the matomezu screen, and then comes as the user's request, or as-user, it comes at once as the user's request) and listed (listed: list_workrooms without arguments shows its workrooms; hidden: it does not, but list_workrooms with name or host and the refusals of send_message still find them) and rallyLimit (how many messages an AI of that host and an AI of this host may send each other, each way, while neither user talks to them; past it, this host refuses them with rally-limit) and receiverPayloads (not-accepted: payloads from that host to the receivers of this host's plugins are refused, the default; accepted: they are taken; replies this host asked for are taken either way). Only the user pairs, unpairs and changes requests, listed, rallyLimit and receiverPayloads.",
  role: "paired-hosts",
  record: z.strictObject({
    id: z.string().min(1),
    hostId: HOST_ID,
    name: NAME,
    userName: NAME,
    addr: ADDR,
    pairedAt: z.string(),
    lastConnectedAt: z.string(),
    requests: REQUESTS,
    listed: LISTED,
    rallyLimit: RALLY_LIMIT,
    receiverPayloads: RECEIVER_PAYLOADS,
    avatar: ASSET_ID.optional(),
  }),
  keys: { hostId: { type: "text", of: h => h.hostId } },
  assetsOf: record => {
    const avatar = typeof record === "object" && record !== null && "avatar" in record ? record.avatar : undefined
    return ASSET_ID.safeParse(avatar).success ? [avatar as string] : []
  },
})

export const PAIRING_REQUEST = kit.defineSubject({
  id: "pairing-request",
  title: "pairingRequest",
  aiDescription:
    "A request from another host to pair with this host, waiting for the user's answer: hostId, name, userName (as it gave them), addr (where it asked from), code (the connection check code shown on both screens) and requestedAt. Only the user accepts or declines it; it goes away when the other host gives up or after a while.",
  role: "pairing-requests",
  record: z.strictObject({
    id: z.string().min(1),
    hostId: HOST_ID,
    name: NAME,
    userName: NAME,
    addr: ADDR,
    code: z.string().regex(/^[0-9]{6}$/),
    requestedAt: z.string(),
  }),
  keys: { hostId: { type: "text", of: r => r.hostId } },
})

export type PairedHost = z.output<typeof PAIRED_HOST.record>

// 同じホスト id の頼み・ペアリングしたホストを、索引キーだけ読む
const readsRequest = (hostId: string) =>
  ({ subject: PAIRING_REQUEST.id, where: [{ key: "hostId", eq: hostId }], keysOnly: true }) as const
const readsPaired = (where: readonly { key: "hostId"; eq: string }[]) =>
  ({ subject: PAIRED_HOST.id, where, keysOnly: true }) as const

const hasHost = (ctx: ActionContext, subject: typeof PAIRED_HOST.id | typeof PAIRING_REQUEST.id, hostId: string) =>
  Object.values(ctx.keys?.[subject] ?? {}).some(k => k.hostId === hostId)

export const PAIRING_REQUEST_ADD = kit.defineAction({
  id: "pairing-request-add",
  aiDescription:
    "Put a request from another host to pair (only matomezu does this, when the request arrives). Refused when a request from the same host is waiting. Returns the request's id.",
  title: "Put a pairing request",
  target: PAIRING_REQUEST.id,
  userOnly: true,
  runsBetweenHosts: "add-pairing-request",
  reads: args => [readsRequest(args.hostId)],
  args: z.strictObject({
    hostId: HOST_ID,
    name: NAME,
    userName: NAME,
    addr: ADDR,
    code: z.string().regex(/^[0-9]{6}$/),
  }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this puts a new pairing request: leave on out" }
    if (hasHost(ctx, PAIRING_REQUEST.id, args.hostId)) return { declined: "a request from that host is waiting" }
    const id = ctx.newId()
    return { next: { id, ...args, requestedAt: ctx.now }, result: { request: id } }
  },
})

export const PAIRING_ACCEPT = kit.defineAction({
  id: "pairing-accept",
  aiDescription:
    "Accept the pairing request named by on.record (only the user): the request goes and the host is put among the paired hosts, in one transaction. Refused when that host is paired already.",
  title: "Accept a pairing request",
  target: PAIRING_REQUEST.id,
  userOnly: true,
  writes: [PAIRED_HOST.id],
  // 宛先の頼みのホスト id は引数に無いので、ペアリングしたホストの索引キーを全部読む（数は少ない）
  reads: () => [readsPaired([])],
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the pairing request to accept with on.record" }
    if (hasHost(ctx, PAIRED_HOST.id, now.hostId)) return { declined: "that host is paired already" }
    const id = ctx.newId()
    const host: PairedHost = {
      id,
      hostId: now.hostId,
      name: now.name,
      userName: now.userName,
      addr: "",
      pairedAt: ctx.now,
      lastConnectedAt: ctx.now,
      requests: "ask-user",
      listed: "listed",
      rallyLimit: PAIRED_HOST_RALLY_LIMIT.default,
      receiverPayloads: "not-accepted",
    }
    return {
      next: REMOVED,
      others: [{ subject: PAIRED_HOST.id, id, record: host }],
      result: { pairedHost: id },
    }
  },
})

export const PAIRING_DECLINE = kit.defineAction({
  id: "pairing-decline",
  aiDescription:
    "Decline the pairing request named by on.record and remove it (only the user; matomezu also removes it when the other host gives up or it waits too long).",
  title: "Decline a pairing request",
  target: PAIRING_REQUEST.id,
  userOnly: true,
  runsBetweenHosts: "remove-pairing-request",
  args: z.strictObject({}),
  run: now =>
    now === NO_RECORD
      ? { declined: "name the pairing request to decline with on.record" }
      : { next: REMOVED, result: {} },
})

export const PAIRED_HOST_ADD = kit.defineAction({
  id: "paired-host-add",
  aiDescription:
    "Put a paired host (only matomezu does this, when the other host accepted this host's request). Refused when that host is paired already. Returns its id.",
  title: "Put a paired host",
  target: PAIRED_HOST.id,
  userOnly: true,
  runsBetweenHosts: "add-paired-host",
  reads: args => [readsPaired([{ key: "hostId", eq: args.hostId }])],
  args: z.strictObject({ hostId: HOST_ID, name: NAME, userName: NAME, addr: ADDR }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this puts a new paired host: leave on out" }
    if (hasHost(ctx, PAIRED_HOST.id, args.hostId)) return { declined: "that host is paired already" }
    const id = ctx.newId()
    return {
      next: {
        id,
        ...args,
        pairedAt: ctx.now,
        lastConnectedAt: ctx.now,
        requests: "ask-user",
        listed: "listed",
        rallyLimit: PAIRED_HOST_RALLY_LIMIT.default,
        receiverPayloads: "not-accepted",
      },
      result: { pairedHost: id },
    }
  },
})

export const PAIRED_HOST_REMOVE = kit.defineAction({
  id: "paired-host-remove",
  aiDescription:
    "Unpair the paired host named by on.record (only the user): it is removed here, and matomezu tells the other host, which removes this host too.",
  title: "Unpair a host",
  target: PAIRED_HOST.id,
  userOnly: true,
  runsBetweenHosts: "remove-paired-host",
  args: z.strictObject({}),
  run: now =>
    now === NO_RECORD ? { declined: "name the paired host to unpair with on.record" } : { next: REMOVED, result: {} },
})

export const PAIRED_HOST_CONNECTED_MARK = kit.defineAction({
  id: "paired-host-connected-mark",
  aiDescription:
    "Write that the paired host named by on.record is connected now, as its lastConnectedAt, with the name, userName and avatar (an asset id, or empty for none) it gave when they are given (only matomezu does this, when it finds the host connected).",
  title: "Write that a host is connected",
  target: PAIRED_HOST.id,
  userOnly: true,
  runsBetweenHosts: "mark-paired-host-connected",
  args: z.strictObject({ name: NAME.optional(), userName: NAME.optional(), avatar: AVATAR.optional() }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the paired host that is connected with on.record" }
    const { avatar: _, ...rest } = now
    const avatar = args.avatar ?? now.avatar ?? ""
    return {
      next: {
        ...rest,
        lastConnectedAt: ctx.now,
        ...(args.name === undefined ? {} : { name: args.name }),
        ...(args.userName === undefined ? {} : { userName: args.userName }),
        ...(avatar === "" ? {} : { avatar }),
      },
      result: {},
    }
  },
})

// 利用者だけが替える項目のアクションが、ペアリングしたホストを名指されなかったときの断り
const NO_HOST = { declined: "name the paired host to change with on.record" }

export const PAIRED_HOST_REQUESTS_SET = kit.defineAction({
  id: "paired-host-requests-set",
  aiDescription:
    "Change how messages from the AIs of the paired host named by on.record are taken (only the user): ask-user or as-user.",
  title: "Change how requests from a host are taken",
  target: PAIRED_HOST.id,
  userOnly: true,
  args: z.strictObject({ requests: REQUESTS }),
  run: (now, args) => (now === NO_RECORD ? NO_HOST : { next: { ...now, requests: args.requests }, result: {} }),
})

export const PAIRED_HOST_LISTED_SET = kit.defineAction({
  id: "paired-host-listed-set",
  aiDescription:
    "Change whether list_workrooms without arguments shows the workrooms of the paired host named by on.record (only the user): listed or hidden.",
  title: "Change whether a host is on the host list for AIs",
  target: PAIRED_HOST.id,
  userOnly: true,
  args: z.strictObject({ listed: LISTED }),
  run: (now, args) => (now === NO_RECORD ? NO_HOST : { next: { ...now, listed: args.listed }, result: {} }),
})

export const PAIRED_HOST_RECEIVER_PAYLOADS_SET = kit.defineAction({
  id: "paired-host-receiver-payloads-set",
  aiDescription:
    "Change whether payloads from the paired host named by on.record to the receivers of this host's plugins are taken (only the user): not-accepted or accepted.",
  title: "Change whether a host's plugin messages are allowed",
  target: PAIRED_HOST.id,
  userOnly: true,
  args: z.strictObject({ receiverPayloads: RECEIVER_PAYLOADS }),
  run: (now, args) =>
    now === NO_RECORD ? NO_HOST : { next: { ...now, receiverPayloads: args.receiverPayloads }, result: {} },
})

export const PAIRED_HOST_RALLY_LIMIT_SET = kit.defineAction({
  id: "paired-host-rally-limit-set",
  aiDescription:
    "Change how many messages an AI of the paired host named by on.record and an AI of this host may send each other, each way, while neither user talks to them (only the user): 1 to 50.",
  title: "Change the AI rally limit of a host",
  target: PAIRED_HOST.id,
  userOnly: true,
  args: z.strictObject({ rallyLimit: RALLY_LIMIT }),
  run: (now, args) => (now === NO_RECORD ? NO_HOST : { next: { ...now, rallyLimit: args.rallyLimit }, result: {} }),
})
