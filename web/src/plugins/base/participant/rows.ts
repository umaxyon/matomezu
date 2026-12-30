// ワークルームごとの行（参加者リストの 1 行）: ワークルーム・いる参加者・様子・管理者か・作業の様子。画面（コントロールセンターなど）は、判定を自分で持たずにこの行を読む。
// 管理者のワークルームは先頭に出し、ほかは受け取った順（作った順）。管理者の印が指すワークルームが無ければ、管理者は無い。
// 様子は 3 つ: 空室（いる参加者が無い）・準備中（受け入れたあと、AI のフックが参加を伝えるまで）・参加済み（準備中でない）。生きているかは行の様子でなく、最後に呼ばれた時刻（calledAt）と、起こす知らせを渡せる matomezu watch がつながっているか（wake）で見る
import { REFRESH_MODES, type RefreshMode } from "../../../core/def/action"
import type { WakeReach } from "../../../core/settings"
import type { ToolDenial } from "../../../store/host-state"
import type { ContextUse, ParticipantLive } from "../../../store/state"
import type { Participant, Workroom } from "."
import type { WorkroomActivity } from "./activity"
import { NO_CONTEXT_USE } from "./context-gauge"
import { NO_EFFORT, shownModel } from "./live"
import { NOT_CALLED, occupantOf } from "./workroom"

export { NOT_CALLED }

// unknown: 参加者のレコードがこの窓に届かない（ビジターの窓。種類が shownToVisitors を書かない）ので、いるかも様子も分からない
export type WorkroomState = "empty" | "preparing" | "ready" | "unknown"

// 空室で、いる参加者が無いときの値
export const NO_OCCUPANT = "none"
// 画面に出すモデルが無い（空室の）ときの値（モデルの名前はどんな文字列にもなるので、文字列でない定数）
export const NO_MODEL: unique symbol = Symbol("no model")
// git のブランチが知らされていないときの値（ブランチの名前はどんな文字列にもなるので、文字列でない定数）
export const NO_BRANCH: unique symbol = Symbol("no branch")
// その名前で入りたいと頼んでいる参加者がいないときの、頼んだ時刻の値
export const NOT_REQUESTED = "none"
// AI の UI が分からない（参加を頼んだ AI が添えなかった）ときの値（AI の UI はどんな文字列にもなるので、文字列でない定数）
export const NO_AI_UI: unique symbol = Symbol("no AI UI")

export interface WorkroomRow {
  room: Workroom
  participant: Participant | typeof NO_OCCUPANT // いる参加者（空室なら NO_OCCUPANT）
  state: WorkroomState
  admin: boolean
  model: string | typeof NO_MODEL // 画面に出すモデル（AI のフックが知らせた今のモデルを、参加を頼んだときのモデルより先に。空室なら NO_MODEL）
  effort: string | typeof NO_EFFORT // モデルの effort（AI のフックが知らせた物。空室か、分からなければ NO_EFFORT）
  branch: string | typeof NO_BRANCH // git のブランチ（知らされた参加者だけ。ほかは NO_BRANCH）
  repository: "found" | "none" | "unknown" // 参加を頼んだときの作業フォルダに Git のリポジトリがあるか（空室か、添えなければ unknown）
  aiUi: string | typeof NO_AI_UI // AI の UI（参加を頼んだ AI が添えた物。頼み直しで書き換わる。空室か、添えなければ NO_AI_UI）
  calledAt: string | typeof NOT_CALLED // 参加者が最後に呼ばれた時刻（呼ばれていなければ NOT_CALLED）
  wake: WakeReach // 参加者に、起こす知らせを渡せる matomezu watch がつながっているか（空室なら none）
  requestedAt: string | typeof NOT_REQUESTED // このワークルームの名前で入りたいと頼んでいる要求中の参加者の、頼んだ時刻（いちばん新しいもの。無ければ NOT_REQUESTED）
  activity: WorkroomActivity | "unknown" // 作業の様子（activity.ts。見せるためだけ。答える種類が無ければ unknown）
  contextUse: ContextUse | typeof NO_CONTEXT_USE // 参加者の会話の今のコンテキストの量（AI のフックが知らせた物。空室か、分からなければ NO_CONTEXT_USE）
  refreshModes: readonly RefreshMode[] // 参加者の AI のプログラムが名乗った、できるリフレッシュリクエストのやり方（知っている物だけ。空室なら空）
  pendingUpdate: "restart" | "none" // 参加者の会話が、起動し直さないと AI ごとの部品か MCP の本体の更新が入らないか（restart。ほかと空室は none）
  stalled: boolean // 参加者が停滞しているか（常駐が決める。stall.ts。空室なら偽）
  waitingWakes: number // 未配達のメッセージ（AI 未達）（起こす知らせのキューに溜まったまま AI に渡せない物）の数（常駐が決める。会話を動かせば渡る。空室なら 0）
  askingPermission: boolean // 参加者の AI のプログラムが、ツールの使用の許可を利用者に求めていて、利用者がまだ答えていないか（常駐が決める。空室なら偽）
  workingUnreached: boolean // 参加者が、起こす知らせの通り道が切れたまま、ターンの途中か（常駐が決める。最近動いたかは useWorkingUnreached。空室なら偽）
  toolDenied: boolean // 参加者が、AI のプログラムの自動の判定にツールの使用を断られて止まっているか（常駐が決める。空室なら偽）
}

// 停滞していない参加者の、動いていない分の値（useStalledMinutes）
export const NOT_STALLED = "none"

// 管理者の印の後任待ち: 指していたワークルームが消えた印（消した書き込みと同じ書き込みで core が書く。ADMIN_MARK の boundRecords）。
// 次に受け入れたワークルームが管理者になる。利用者が選ぶ none とは別
export const ADMIN_SUCCESSOR = "successor"

// 練習用の AI の参加者の ai の値
export const TOUR_AI = "matomezu-tour"

// 参加者が練習用の AI か（AI のフックが無いので、参加の知らせを待たない）。モデルの名前が空なのは練習用の AI だけ（参加の要求は、空の名前を断る）
const isTourAI = (p: { ai: string; model: string }): boolean => p.ai === TOUR_AI && p.model === ""

// 管理者の印の値 workroom がワークルームの id か（none と後任待ちは違う）
export const pointsAtWorkroom = (workroom: string): boolean => workroom !== "none" && workroom !== ADMIN_SUCCESSOR

// 管理者の印（ADMIN_MARK のレコード。無い・none・後任待ちなら undefined）が指す、ワークルームの id
export function adminRoomOf(mark: { workroom: string } | undefined): string | undefined {
  return mark && pointsAtWorkroom(mark.workroom) ? mark.workroom : undefined
}

export function workroomRows(input: {
  rooms: readonly Workroom[] // 作った順
  participants: readonly Participant[]
  admin: string | undefined // 管理者のワークルームの id（adminRoomOf）
  ready: readonly string[] // 準備中でない参加者の id
  live: Readonly<Record<string, ParticipantLive>>
  denials: readonly ToolDenial[] // 自動判定の断りで止まっている参加者の、その断り
  calls: Readonly<Record<string, string>> // 参加者の id → 最後に呼ばれた時刻
  activities: Readonly<Record<string, WorkroomActivity | "unknown">> // ワークルームの id → 作業の様子（無ければ unknown）
  unreached?: true // 参加者のレコードがこの窓に届かない（どの行も、様子を unknown にする）
}): WorkroomRow[] {
  const rows = input.rooms.map((room): WorkroomRow => {
    const participant = occupantOf(input.participants, room)
    const live = participant ? input.live[participant.id] : undefined
    const calledAt = participant ? input.calls[participant.id] : undefined
    const requestedAt = input.participants
      .filter(p => p.state === "requested" && p.wantedName === room.name)
      .map(p => p.requestedAt)
      .sort()
      .at(-1)
    return {
      room,
      participant: participant ?? NO_OCCUPANT,
      state: input.unreached
        ? "unknown"
        : !participant
          ? "empty"
          : isTourAI(participant) || input.ready.includes(participant.id)
            ? "ready"
            : "preparing",
      admin: room.id === input.admin,
      model: participant ? shownModel(participant, live) : NO_MODEL,
      effort: live?.effort ? live.effort : NO_EFFORT,
      branch: live?.branch ? live.branch : NO_BRANCH,
      repository: live?.repository ?? "unknown",
      aiUi: participant?.aiUi ?? NO_AI_UI,
      calledAt: calledAt ? calledAt : NOT_CALLED,
      wake: live?.wake ?? "none",
      requestedAt: requestedAt ? requestedAt : NOT_REQUESTED,
      activity: input.activities[room.id] ?? "unknown",
      contextUse: live?.contextUse ?? NO_CONTEXT_USE,
      refreshModes: REFRESH_MODES.filter(m => live?.refreshModes?.includes(m)),
      pendingUpdate: live?.pendingUpdate ?? "none",
      stalled: live?.stalled === true,
      waitingWakes: live?.waitingWakes ?? 0,
      askingPermission: live?.askingPermission === true,
      workingUnreached: live?.workingUnreached === true,
      toolDenied: participant !== undefined && input.denials.some(d => d.participant === participant.id),
    }
  })
  return [...rows.filter(r => r.admin), ...rows.filter(r => !r.admin)]
}

// 管理者か: 管理者の印が指すワークルームに入っているワーカー（admin は adminRoomOf が答えるワークルームの id）
export const isAdminParticipant = (p: Participant, admin: string | undefined): boolean =>
  p.state === "joined" && admin !== undefined && p.workroom === admin

// 通り道が切れたままターンの途中の参加者を、動いていると見せ続ける、最後に動いてからの長さ（ターンの終わりが届かないまま止まった AI を、見せ続けない）
const TURN_SHOWN_MS = 10 * 60_000

// 起こす知らせの通り道が切れた参加者が、時点 nowMs でターンの途中と見せるか（ターンの途中で、最近動いた）。知らせは届かないので、生きているとはしない
export const isWorkingUnreached = (row: Pick<WorkroomRow, "workingUnreached" | "calledAt">, nowMs: number): boolean =>
  row.workingUnreached && nowMs - Date.parse(row.calledAt) < TURN_SHOWN_MS
