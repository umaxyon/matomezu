// ツアーの場面: 中央の説明 → 利用者が押す（押す所だけを明るくする） → 結果、の 3 段を 1 つのツアーの場面として、並びの順に見せる。
// 本物の画面の上で、ツアー用データ（窓の中だけの書き込み）を使って進む。持ち方は state.ts の SceneRun、描くのは SceneView.tsx

// 1 つのツアーの場面の数の上限
export const MAX_SCENES = 8

// 押す所 1 つ: 指すランドマーク landmarks（2 つ以上なら、見えている物のどれを押してもよい）と、そばに出す文 text
export interface ShownPress {
  landmarks: readonly string[]
  text: string
}

// ツアーの場面 1 つ（文は利用者の言語にした物）。step は右下の一覧に出す短い名前、view は押す所・結果を見せる前に窓に出す画面、
// ends はツアーの場面が終わるアクション（どれか 1 つが行われたら終わる）、after は終わったあと base が行うツアー用データのアクション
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

// 最後のツアーの場面のあとに、中央に出す説明
export interface ShownEnding {
  title: string
  text: string
  picture?: string
}

// ツアーの場面の段: 中央の説明・押している間・終わった結果
export type ScenePhase = "explain" | "press" | "result"

// ツアーの場面の始めからあとに行ったアクション done に、ツアーの場面が終わるアクション ends のどれかがあるか
export const sceneDone = (done: readonly string[], from: number, ends: readonly string[]): boolean =>
  done.slice(from).some(action => ends.includes(action))
