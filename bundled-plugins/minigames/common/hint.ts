// 地雷さがしとクロンダイクに共通の、AI にヒントを頼む流れ: 卓が持つ状態（待っている 1 通・頼んだワークルーム・届かなかった理由）、
// 頼む 1 通の組み立て、返事を受けてよいかの守り、届かなかった時の卓。リバーシの 1 通（AI の手番・相手のホスト）は別の流れなので入れない
import { type Payload, type Undelivered, z } from "matomezu"

export const HINT_STATE = {
  waiting: z.string().min(1).optional(), // ヒントを頼んだ 1 通の id（返事を待っている間だけ）
  asked: z.string().min(1).optional(), // waiting の 1 通を送ったワークルーム（ほかのワークルームの返事は断る）
  stopped: z.string().optional(), // ヒントを頼んだ 1 通が届かなかった理由
}
type HintState = { status: string; waiting?: string; asked?: string; stopped?: string }

// レシーバーの run が受ける、届いた 1 通（ctx.received）のうち、守りに使う所
type Arrived = { inReplyTo?: string; from: { kind: string; hostId?: string; workroom?: string } }

// 頼む 1 通: id の封筒をワークルームへ。返事は receive に、届かなければ undelivered に、どちらも卓 on へ
export function hintLetter(
  on: string,
  id: string,
  workroom: string,
  text: string,
  receivers: { receive: string; undelivered: string },
): Payload {
  return {
    id,
    to: { workroom },
    text,
    replyReceiver: { receiver: receivers.receive, on },
    undelivered: { receiver: receivers.undelivered, on },
  }
}

// 頼んだあとの卓の状態（前のヒントと届かなかった理由を消す）
export const asking = (id: string, workroom: string) => ({ waiting: id, asked: workroom, stopped: undefined })

// 返事を受けてよいか: 遊んでいる間に、待っている 1 通への、頼んだこのホストのワークルームの AI の返事だけ。受ける時は返したワークルーム、受けない時は断りを返す
export function replyFrom(now: HintState, r: Arrived | undefined): { workroom: string } | { declined: string } {
  if (now.status !== "playing" || !r || r.inReplyTo === undefined || r.inReplyTo !== now.waiting)
    return { declined: "This letter is no longer waiting for a hint." }
  if (
    r.from.kind !== "ai" ||
    r.from.hostId !== undefined ||
    r.from.workroom === undefined ||
    r.from.workroom !== now.asked
  )
    return { declined: "Only the AI that was asked replies." }
  return { workroom: r.from.workroom }
}

// 届かなかった時の卓: 待っている 1 通なら、待つのをやめて理由を残す（古い 1 通なら変えない）
export function afterUndelivered<G extends HintState>(now: G, args: Undelivered): G {
  if (args.envelope !== now.waiting) return now
  return { ...now, waiting: undefined, stopped: args.detail ?? args.reason }
}
