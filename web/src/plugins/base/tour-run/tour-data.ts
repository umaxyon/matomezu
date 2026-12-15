// ツアー用データを作る: 使い方のツアーの、データを作るアクション（ツアーの tourData とツアーの場面の after）を、窓の中だけの書き込みの中で並びの順に行う
import type { MatomezuInstance } from "../../../store/instance"

// ツアー用データを作るアクションの id → そのアクションが返した物（作らないツアーでは、何も無い）
export type TourMade = Readonly<Record<string, unknown>>

// どれかのアクションが断られて、ツアー用データを作れなかった
export const NOT_PREPARED: unique symbol = Symbol("not prepared")

// アクションの並び actions を、ツアー tour の引数 { tour, made } で行い、before に足した物を返す（窓の中だけの書き込みを始めてから呼ぶ）
export function makeTourData(
  instance: Pick<MatomezuInstance, "actions">,
  actions: readonly string[],
  tour: string,
  before: TourMade,
): TourMade | typeof NOT_PREPARED {
  let made = before
  for (const action of actions) {
    const done = instance.actions.performById(action, { tour, made }, undefined)
    if (!done.ok || "confirmed" in done) return NOT_PREPARED
    made = { ...made, [action]: done.result }
  }
  return made
}
