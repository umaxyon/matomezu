// 答えの画像のうち、置き場に置いている最中の物（窓に 1 つ。ほかの問いへ移っても残り、戻ったときに枚数を数える）
import { batchesAfter, type ImageBatch } from "../../base"
import { kit } from "./kit"

// シートとページの組（puttingKey） → まとまりの並び（空になった組は持たない）
export type ImagesPutting = Readonly<Record<string, readonly ImageBatch[]>>
const NONE: ImagesPutting = {}
export const IMAGES_PUTTING = kit.definePluginStateOf<ImagesPutting>()({
  id: "images-putting",
  scope: "window",
  default: NONE,
})

// シート sheet のページ page の答えの組の名前（問い直すと別のシートになり、前のシートの分を数えない）
export const puttingKey = (sheet: string, page: string): string => `${sheet}/${page}`

// シート sheet のページ pages の答えのどれかに、置いている最中の画像があるか
export const puttingIn = (now: ImagesPutting, sheet: string, pages: readonly { id: string }[]): boolean =>
  pages.some(p => now[puttingKey(sheet, p.id)] !== undefined)

// 組 key で、まとまり batch を置き始めた（running が真）か、置き終えたあとの値
export function puttingAfter(now: ImagesPutting, key: string, batch: ImageBatch, running: boolean): ImagesPutting {
  const { [key]: batches = [], ...rest } = now
  const left = batchesAfter(batches, batch, running)
  return left.length > 0 ? { ...rest, [key]: left } : rest
}
