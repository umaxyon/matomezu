// アノテーションの結び付く物の並び（core の Anchors。1 つ以上。物の id かスパン）を、base の機能が扱う所
import { z } from "zod"
import {
  type Anchor,
  AnchorSchema,
  type Anchors,
  anchorsOf,
  isIdAnchor,
  isRangeAnchor,
  NO_ANCHORS,
} from "../../../core/annotation"

// 結び付く物を見分ける文字列（id はそのまま。スパンはフィールドと位置から、鳥レンジは画面区画と割合と鳥レンジ表示対象から作り、id と重ならない形）。画面の表や、同じ物かを比べるのに使う
export const anchorKey = (anchor: Anchor): string =>
  isIdAnchor(anchor)
    ? anchor
    : isRangeAnchor(anchor)
      ? `range:${JSON.stringify([anchor.regions, anchor.x, anchor.y, anchor.w, anchor.h, anchor.content])}`
      : `span:${anchor.field}:${anchor.start}:${anchor.end}`

// アクションの引数の、結び付く物: 物の id かスパンの並び（1 つ以上）で受け、同じ物を 1 つにまとめる
export const AnchorsArg = z
  .array(AnchorSchema)
  .min(1)
  .transform((list, ctx) => {
    const anchors = anchorsOf(distinct(list))
    if (anchors !== NO_ANCHORS) return anchors
    ctx.issues.push({ code: "custom", message: "anchors must not be empty", input: list })
    return z.NEVER
  })

// 並び list の、同じ物（anchorKey が同じ）を 1 つにした並び
function distinct(list: readonly Anchor[]): Anchor[] {
  const seen = new Set<string>()
  return list.filter(a => !seen.has(anchorKey(a)) && seen.add(anchorKey(a)))
}

// 並び list に、anchor と同じ物があるか
export const hasAnchor = (list: readonly Anchor[], anchor: Anchor): boolean =>
  list.some(a => anchorKey(a) === anchorKey(anchor))

// 結び付く物の最後の 1 つ（吹き出しや目印はその傍に立つ）
export const lastAnchor = (anchors: Readonly<Anchors>): Anchor => anchors[anchors.length - 1] ?? anchors[0]
