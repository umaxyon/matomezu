// 参加者まわりで core が持つ取り決め: AI が参加を頼むとき・利用者が要求をキャンセルするとき・参加者のセッションが終わったとき・AI が利用者を長く待つときに行うアクション（役で引く）。
// 参加者とワークルームのデータ（レコード）の形は base が対象の定義で決め、常駐が読む所は対象の定義の役（SubjectDef の role）で引く
import type { CoreCatalog } from "./core-catalog"

// 常駐が参加を頼んだ AI について、参加者を作るアクションと頼み直しを書くアクション（runsWhenAIJoins の make-participant・rejoin-participant）に渡す引数の名前。
// 常駐はこの名前だけを渡す（Go の名前はホストのエンジンから受けてテストで見張る）。アクションの引数は、どれも受け付ける
export const JOIN_ARG_NAMES = [
  "ai",
  "model",
  "env",
  "link",
  "sessionName",
  "aiUi",
  "adeWorkspace",
  "wantedName",
] as const
export type JoinArgName = (typeof JOIN_ARG_NAMES)[number]
// どれも文字列。ai・model・env は必ず渡す。link は参加の id で頼み直したときに無い。adeWorkspace・wantedName は参加者を作るときだけ
// 引数 adeWorkspace（ADE のワークスペースの名前）の、いちばん多い文字の数。常駐（internal/server/join.go）も、参加の頼みをこの数で断る
export const ADE_WORKSPACE_MAX = 120
// 引数 model（モデルの名前）の、いちばん長い長さ（JavaScript の文字列の長さ）。MCP（internal/mcp/tools_workrooms.go）は、
// AI のプログラムが知らせたモデルの名前がこれを超えれば、AI が書いた名前を使う
export const MODEL_NAME_MAX = 80

// 開発用の再参加の承認で、常駐が受け入れのアクション（runsWhenAIJoins の accept-participant）に渡す引数の名前: 入るワークルーム workroom と、そこから外す参加者 occupant（いなければ渡さない）
export const ACCEPT_ARG_NAMES = ["workroom", "occupant"] as const
export type AcceptArgName = (typeof ACCEPT_ARG_NAMES)[number]

// AI が参加を頼むときに行うアクション（アクションの定義が runsWhenAIJoins で名乗る物。参加者を作る participant と、受け入れ済みの参加者の頼み直しを書く rejoin と、
// 開発用の再参加の承認で受け入れる accept。rejoin・accept は無くてもよい）と、要求をキャンセルとして終えるアクション（cancelsJoinRequest で名乗る物。無くてもよい）の id。参加者を作るアクションが無ければ null
export function joinActions(
  catalog: CoreCatalog,
): { participant: string; rejoin?: string; accept?: string; cancel?: string; model?: string } | null {
  let participant: string | undefined
  let rejoin: string | undefined
  let accept: string | undefined
  let model: string | undefined
  let cancel: string | undefined
  for (const a of catalog.actions.values()) {
    if (a.runsWhenAIJoins === "make-participant") participant = a.id
    if (a.runsWhenAIJoins === "rejoin-participant") rejoin = a.id
    if (a.runsWhenAIJoins === "accept-participant") accept = a.id
    if (a.runsWhenAIJoins === "remember-model") model = a.id
    if (a.cancelsJoinRequest) cancel = a.id
  }
  if (!participant) return null
  return {
    participant,
    ...(rejoin ? { rejoin } : {}),
    ...(accept ? { accept } : {}),
    ...(model ? { model } : {}),
    ...(cancel ? { cancel } : {}),
  }
}

// 参加者のセッションが終わったときに常駐が行うアクション（アクションの定義が runsWhenAIEnds で名乗る物）の id。無ければ null
export function endActions(catalog: CoreCatalog): { leave: string } | null {
  for (const a of catalog.actions.values()) if (a.runsWhenAIEnds) return { leave: a.id }
  return null
}

// AI が利用者を長く待つときに常駐が利用者として行う役: 待ち催促の郵便を足す（nudge）・AI待機対象に全部答えた待ち催促の郵便に答えたと記す（settle）
export const WAIT_LONG_ROLES = ["nudge", "settle"] as const
export type WaitLongRole = (typeof WAIT_LONG_ROLES)[number]

// 役ごとの、名乗るアクション（アクションの定義が runsWhenAIWaitsLong で名乗る物）の id（名乗る物の無い役は入らない）
export function waitLongActions(catalog: CoreCatalog): Partial<Record<WaitLongRole, string>> {
  const out: Partial<Record<WaitLongRole, string>> = {}
  for (const a of catalog.actions.values()) if (a.runsWhenAIWaitsLong) out[a.runsWhenAIWaitsLong] = a.id
  return out
}
