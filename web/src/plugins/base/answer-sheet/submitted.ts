// サブミットした直後の ✓: サブミットを押したステージに、控えの id と、消えたクエスチョンのページを覚える（ステージの範囲。画面の場所に入れないので、ステージを閉じる・読み直すと消える）。
// クエスチョンが消えてステージが隣のページへ移ったのでは消さず、そのあとステージのページが替わったら（利用者が開いた・AI が見せた・戻る、どれでも）消す。［閉じる］でも消す
import { kit } from "../kit"

// まだ隣のページを見ていない印
export const NOT_SEEN = ""

export interface SubmittedShown {
  receipt: string // 控えの id（サブミットしたアンサーシートの id）
  gone: readonly string[] // サブミットで消えたクエスチョンのページの id
  seen: string // 消えたあとに初めて見せたページ（まだなら NOT_SEEN）
}

export const SUBMITTED_SHOWN = kit.definePluginStateOf<SubmittedShown>()({
  id: "submitted-shown",
  scope: "stage",
})

// ステージがページ shown を見せたときの、覚えた物 value の次（"clear" なら消す。同じなら value をそのまま返す）
export function submittedShownNext(value: SubmittedShown, shown: string): SubmittedShown | "clear" {
  if (value.gone.includes(shown)) return value
  if (value.seen === NOT_SEEN) return { ...value, seen: shown }
  return value.seen === shown ? value : "clear"
}
