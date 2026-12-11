// コンテキストの棒: 参加者の会話の今のコンテキストの量を、上限に対する割合と数で見せる形。上限の選びと 9 割の判断は、ここ 1 か所で決める。
// 上限は利用者の設定の項目 context-scale で選ぶ（自動か、決まった量）
import { z } from "zod"
import type { ContextUse } from "../../../store/state"
import { kit } from "../kit"

// 会話の今のコンテキストの量が分からない（知らされていない・読めない）ときと、棒を出さないときの値
export const NO_CONTEXT_USE = "none"

// 上限の選び方: auto は AI の側の上限（自動で縮める所、無ければモデルの上限。ContextUse の aiScale）、数はその量（トークン）
export type ContextScale = "auto" | number

// 選べる上限の量（トークン）
export const CONTEXT_SCALE_CHOICES = [200_000, 300_000, 500_000, 1_000_000] as const

// コンテキストバー上限（利用者の設定の項目）: auto か、CONTEXT_SCALE_CHOICES の量
export const CONTEXT_SCALE = kit.defineSetting({
  id: "context-scale",
  title: "Context bar limit",
  help: kit.message(
    "The amount at which the context bar is full. Auto: for Claude Code, where it starts compacting by itself (the model's limit when that is not set); for Codex, the limit Codex shows",
  ),
  schema: z.union([z.literal("auto"), ...CONTEXT_SCALE_CHOICES.map(n => z.literal(n))]),
  default: "auto",
  optionTitles: {
    auto: kit.message("Auto"),
    "200000": kit.message("200K"),
    "300000": kit.message("300K"),
    "500000": kit.message("500K"),
    "1000000": kit.message("1M"),
  },
})

// 利用者の設定の項目 context-scale の値 value を上限にする（数でなければ auto）
export const contextScaleOf = (value: unknown): ContextScale => (typeof value === "number" ? value : "auto")

// 棒と数を赤にする、上限に対する割合
const NEAR_FULL = 0.9

export interface ContextGauge {
  readonly fill: number // 棒を満たす割合（0 から 1。上限を超えたら 1）
  readonly thousands: number // 今の量を千で割って四捨五入した数（120k の 120）
  readonly nearFull: boolean // 今の量が上限の 9 割以上か
}

// 会話の今のコンテキストの量 use を、上限 scale で見せる形（量が分からないか、上限が正の数でなければ NO_CONTEXT_USE）
export function contextGauge(
  use: ContextUse | typeof NO_CONTEXT_USE,
  scale: ContextScale,
): ContextGauge | typeof NO_CONTEXT_USE {
  if (use === NO_CONTEXT_USE) return NO_CONTEXT_USE
  const size = scale === "auto" ? use.aiScale : scale
  if (!(size > 0)) return NO_CONTEXT_USE
  const ratio = use.used / size
  return { fill: Math.min(Math.max(ratio, 0), 1), thousands: Math.round(use.used / 1000), nearFull: ratio >= NEAR_FULL }
}
