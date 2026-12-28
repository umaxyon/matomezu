// アクションが外へ送る物（matomezu ペイロード・AI 編集チケット・リフレッシュリクエスト）の確かめ: 送れる対象のアクションか、アクターが送れるか、送り先の形が合うか

import { isAI, NO_WORKROOM, workroomOfActor } from "./actor"
import { ASSET_ID_PATTERN } from "./assets"
import type { CoreCatalog } from "./core-catalog"
import type { ActionContext, ActionDef, ActionTarget, AIEditTicketChange, Done, RefreshRequest } from "./def/action"
import {
  isOtherHostPayload,
  isReceiverPayload,
  NO_RECIPIENTS,
  PAYLOAD_ASSETS_MAX,
  type Payload,
  type ReceiverDestination,
  type Receives,
  type SentPayload,
} from "./def/payload"
import { splitId } from "./names"
import { isRecordTarget } from "./perform-checks"
import { type RefusedWith, refusedWith } from "./perform-refusals"

// アクションの run が返した、送る物（送れない対象のアクションなら空）
export interface Sends {
  payloads: readonly SentPayload[]
  aiEditTickets: readonly AIEditTicketChange[]
  refreshRequest?: RefreshRequest
}

// アクション action の run の結果 ran が送る物。アクターか送り先の形が合わなければ、その断り。
// 送る matomezu ペイロードと AI 編集チケットは、レコードか書庫が対象のアクションだけ。ペイロードは、アクターが利用者か、ワークルームに入っている AI のときだけ（送り手はアクター）
export function sendsOf(action: ActionDef, ran: Done<ActionTarget, unknown>, ctx: ActionContext): Sends | RefusedWith {
  const id = action.id
  const sends = action.target === "library" || isRecordTarget(ctx.catalog, action.target)
  const payloads = sends ? (ran.payloads ?? []) : []
  const tickets = sends ? (ran.aiEditTickets ?? []) : []
  // 書庫が対象のアクションのチケットは、writes に書いた種類だけ
  if (
    action.target === "library" &&
    tickets.some(t => !("subject" in t) || !(action.writes ?? []).includes(t.subject as never))
  )
    return refusedWith(`${id} returns an AI edit ticket of a kind it does not write`)
  if (payloads.length > 0 && isAI(ctx.actor) && workroomOfActor(ctx.actor) === NO_WORKROOM)
    return refusedWith("only the user or an AI in a workroom sends payloads")
  if (payloads.length > 0 && action.unattended) return refusedWith(`${id} takes payloads unattended, so it sends none`)
  const unreceived = payloads.map(p => payloadRefusal(ctx.catalog, p)).find(d => d !== null)
  if (unreceived) return refusedWith(unreceived)
  if (action.carryFiles !== "sends" && payloads.some(p => isReceiverPayload(p) && p.carryFile !== undefined))
    return refusedWith(`${id} sends a carry file, which its definition does not say (carryFiles: "sends")`)
  // リフレッシュリクエストは、書庫かレコードが対象のアクションで、アクターがワークルームに入っている AI のときだけ
  const refresh = sends ? ran.refreshRequest : undefined
  if (refresh && (!isAI(ctx.actor) || workroomOfActor(ctx.actor) === NO_WORKROOM))
    return refusedWith("only an AI in a workroom asks to have its conversation refreshed")
  return {
    payloads: payloads.map(p => ({ ...p, plugin: pluginOf(id) })),
    aiEditTickets: tickets,
    ...(refresh ? { refreshRequest: refresh } : {}),
  }
}

// アクション id のプラグイン（名前空間の無い土台のアクションは空）
const pluginOf = (id: string): string => splitId(id).owner ?? ""

// matomezu ペイロード p の送り先とリプライ・届かなかった結果の先が、その印を持つレシーバーでなければ（レシーバー宛てなら、封筒の id が空でも）、AI への説明
function payloadRefusal(catalog: CoreCatalog, p: Payload): string | null {
  const not = (to: ReceiverDestination | undefined, receives: Receives): string | null =>
    to === undefined || catalog.actions.get(to.receiver)?.receives === receives
      ? null
      : `the payload names ${to.receiver}, which is not an action that receives ${receives}`
  const where = isReceiverPayload(p) ? p.to.receiver : p.to.workroom
  // 型で防ぐが、動的に取り込むプラグインは型を通らない
  if (p.to.hostId === "") return `the payload to ${where} has an empty hostId (leave it out for this host)`
  if (p.to.host === "") return `the payload to ${where} has an empty host (leave it out for this host)`
  if (p.to.hostId !== undefined && p.to.host !== undefined)
    return `the payload to ${where} has both hostId and host: give one`
  if (p.noRecipient !== undefined && !NO_RECIPIENTS.includes(p.noRecipient))
    return `the payload to ${where} has noRecipient ${JSON.stringify(p.noRecipient)}: give one of ${NO_RECIPIENTS.join(", ")}`
  if (p.noRecipient !== undefined && (isOtherHostPayload(p) || p.undelivered !== undefined))
    return `the payload to ${where} has noRecipient, which is only for this host and not with undelivered`
  if ((isReceiverPayload(p) || p.undelivered !== undefined) && !p.id) return `the payload to ${where} has no id`
  const undelivered = not(p.undelivered, "undelivered")
  if (isReceiverPayload(p) && p.assets && !fitsPayloadAssets(p.assets))
    return `the payload to ${where} names more than ${PAYLOAD_ASSETS_MAX} assets, the same asset twice, or a string that is not an asset id`
  if (isReceiverPayload(p) && p.carryFile !== undefined && !ASSET_ID_PATTERN.test(p.carryFile))
    return `the payload to ${where} names a string that is not a carry file id`
  if (!isReceiverPayload(p)) return not(p.replyReceiver, "messages") ?? undelivered
  // ほかのホストのレシーバーは、そのホストが確かめる
  return (isOtherHostPayload(p) ? null : not(p.to, "messages")) ?? undelivered
}

// レシーバーへの 1 通が添えるアセットの id が形に合うか（数が上限まで・どれもアセットの id の形・重ならない）
const fitsPayloadAssets = (ids: readonly string[]): boolean =>
  ids.length <= PAYLOAD_ASSETS_MAX && new Set(ids).size === ids.length && ids.every(id => ASSET_ID_PATTERN.test(id))
