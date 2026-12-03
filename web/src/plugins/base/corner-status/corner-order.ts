// 物の右上の角に出すコーナーステータス（corner.tsx）の並べ方。
// 物ごとに分け、コーナーステータスの並びで先の物が先、同じコーナーステータスなら at（ISO 8601 の時点）の新しい物が先、同じなら後に登録した物が先。
// 並びは、UI マッピングのスロット corner-statuses の並び（利用者がパーツポジションで並べ替えた後）
import type { Anchor } from "../../../core/annotation"
import { anchorKey } from "../utils/anchors"

// 角に出す物の登録（V は縁の印の型。並べ方は印を見ない）
export interface CornerEntry<V = unknown> {
  anchor: Anchor // 角に出す物（物の id かスパン）
  status: string // コーナーステータス（スロット corner-statuses に置くウィジェットの id）
  at: string // 同じコーナーステータスの中の順（新しい方が先）
  pointer: V | null // 物が見える所の外にある間に縁に出す印（StandPointer など。無ければ null）
  seq: number // 登録した順
}

// 並べた角に出す物（id と登録）
export interface PlacedCorner<V = unknown> {
  id: string
  entry: CornerEntry<V>
}

// 角に出す物 entries を、物ごとに、コーナーステータスの並び statuses で並べた表（物の順は、物が最初に登録された順。並びに無い物は後ろ）
export function cornersByAnchor<V>(
  entries: ReadonlyMap<string, CornerEntry<V>>,
  statuses: readonly string[],
): ReadonlyMap<string, readonly PlacedCorner<V>[]> {
  const groups = new Map<string, PlacedCorner<V>[]>()
  for (const [id, entry] of [...entries].sort(([, a], [, b]) => a.seq - b.seq)) {
    const group = groups.get(anchorKey(entry.anchor)) ?? []
    group.push({ id, entry })
    groups.set(anchorKey(entry.anchor), group)
  }
  const rank = (status: string) => {
    const i = statuses.indexOf(status)
    return i < 0 ? statuses.length : i
  }
  const first = (a: PlacedCorner<V>, b: PlacedCorner<V>) =>
    rank(a.entry.status) !== rank(b.entry.status)
      ? rank(a.entry.status) - rank(b.entry.status)
      : a.entry.at !== b.entry.at
        ? a.entry.at < b.entry.at
          ? 1
          : -1
        : b.entry.seq - a.entry.seq
  return new Map([...groups].map(([anchor, group]) => [anchor, group.sort(first)]))
}
