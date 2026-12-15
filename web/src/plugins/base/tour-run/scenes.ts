// ツアーの場面: 中央の説明 → 利用者が押す（押す所だけを明るくする） → 結果、の 3 段を 1 つの場面として、並びの順に見せる。
// 本物の画面の上で、ツアー用データ（窓の中だけの書き込み）を使って進む。持ち方は state.ts の SceneRun、描くのは SceneView.tsx
import { landmarkElement } from "../landmark/landmarks"

// 1 つのツアーの場面の数の上限
export const MAX_SCENES = 8

// 押す所 1 つ: 指すランドマーク landmarks（2 つ以上なら、見えている物のどれを押してもよい）と、そばに出す文 text
export interface ShownPress {
  landmarks: readonly string[]
  text: string
}

// 場面 1 つ（文は利用者の言語にした物）。step は右下の一覧に出す短い名前、view は押す所・結果を見せる前に窓に出す画面、
// ends は場面が終わるアクション（どれか 1 つが行われたら終わる）、after は終わったあと base が行うツアー用データのアクション
export interface ShownScene {
  step: string
  title: string
  text: string
  picture?: string
  view?: string
  presses: readonly ShownPress[]
  ends: readonly string[]
  after: readonly string[]
  result: { title: string; text: string; landmark?: string; view?: string }
}

// 最後の場面のあとに、中央に出す説明
export interface ShownEnding {
  title: string
  text: string
  picture?: string
}

// 場面の段: 中央の説明・押している間・終わった結果
export type ScenePhase = "explain" | "press" | "result"

// 今、押してよい所が画面に無い
export const NOTHING_TO_PRESS = null

const pressable = (el: HTMLElement): boolean => !el.matches(":disabled") && el.getAttribute("aria-disabled") !== "true"

// 並び presses のうち、今押させる物の番号 at と要素 els。見えていて押せる物のある、一番後ろの 1 つ
// （並びは押す順の番号ではない: あとに書いた物が見えていれば、そちらを押させる）
export function pressNow(
  presses: readonly ShownPress[],
): { at: number; els: readonly HTMLElement[] } | typeof NOTHING_TO_PRESS {
  for (let at = presses.length - 1; at >= 0; at--) {
    const els = (presses[at]?.landmarks ?? []).flatMap(name => {
      const el = landmarkElement(name)
      return el && pressable(el) ? [el] : []
    })
    if (els.length > 0) return { at, els }
  }
  return NOTHING_TO_PRESS
}

// 場面の始めからあとに行ったアクション done に、場面が終わるアクション ends のどれかがあるか
export const sceneDone = (done: readonly string[], from: number, ends: readonly string[]): boolean =>
  done.slice(from).some(action => ends.includes(action))
