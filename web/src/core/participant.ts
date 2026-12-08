// 参加者まわりで core が持つ取り決め: AI が参加を頼むとき・利用者が要求をキャンセルするとき・参加者のセッションが終わったとき・AI が利用者を長く待つときに行うアクション（役で引く）。
// 参加者とワークルームのデータ（レコード）の形は base が対象の定義で決め、常駐が読む所は対象の定義の役（SubjectDef の role）で引く
import type { CoreCatalog } from "./core-catalog"

// AI が参加を頼むときに行うアクション（アクションの定義が runsWhenAIJoins で名乗る物。参加者を作る participant と、受け入れ済みの参加者の頼み直しを書く rejoin。rejoin は無くてもよい）と、
// 要求をキャンセルとして終えるアクション（cancelsJoinRequest で名乗る物。無くてもよい）の id。参加者を作るアクションが無ければ null
export function joinActions(catalog: CoreCatalog): { participant: string; rejoin?: string; cancel?: string } | null {
  let participant: string | undefined
  let rejoin: string | undefined
  let cancel: string | undefined
  for (const a of catalog.actions.values()) {
    if (a.runsWhenAIJoins === "make-participant") participant = a.id
    if (a.runsWhenAIJoins === "rejoin-participant") rejoin = a.id
    if (a.cancelsJoinRequest) cancel = a.id
  }
  if (!participant) return null
  return { participant, ...(rejoin ? { rejoin } : {}), ...(cancel ? { cancel } : {}) }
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
