// 矢印（描画シェイプ）の形と字: 枠は矢印全体（幅＝長さ、高さ＝矢じりの幅）で、胴の太さと矢じりの長さは高さの半分。矢じりは先・根元・両端のどれか。
// 字は胴の中に 1 行で、大きさは高さで決まり、矢印と一緒に回る。入らない所は … で切る（ビューと truncatedOf は同じ置き場と幅で測る）

import type { Rect, Size } from "../../../plugin-api"
import { joinedRich, type Outline, richWidth } from "../../base"

// 矢じりを付ける端（tip: 先・base: 根元・both: 両端）
export const ARROW_HEADS = ["tip", "base", "both"] as const
export type ArrowHeads = (typeof ARROW_HEADS)[number]

// 押しただけで置く大きさ
export const BLOCK_ARROW_SIZE = { w: 160, h: 48 } as const

// 字の大きさの、高さに対する割合（胴の太さの 6 割）
const TEXT_RATIO = 0.3
// 字のない矢印の胴の長さ（字に合わせた長さの下限）
const EMPTY_SHAFT = 24

// 高さ h の矢印の字の大きさ（px）
export const arrowFontSize = (h: number): number => Math.max(1, Math.round(h * TEXT_RATIO))

// 根元の側と先の側の矢じりの長さ（高さの半分。矢じりの無い端は 0。矢印が短ければ、矢じりで長さを分ける）
function headLengths(size: Size, heads: ArrowHeads): { base: number; tip: number } {
  const count = heads === "both" ? 2 : 1
  const head = Math.min(size.h / 2, size.w / count)
  return { base: heads === "tip" ? 0 : head, tip: heads === "base" ? 0 : head }
}

// 胴の中の字の置き場（枠の中）。左右の余白は字の大きさの半分
export function arrowTextArea(size: Size, heads: ArrowHeads = "tip"): Rect {
  const pad = arrowFontSize(size.h) / 2
  const { base, tip } = headLengths(size, heads)
  return { x: base + pad, y: size.h / 4, w: Math.max(0, size.w - base - tip - 2 * pad), h: size.h / 2 }
}

// 矢印の外形（先は右。inset だけ内側。枠の線の太さの半分を渡すと、線が枠の外へ出ない）
export function arrowOutline(size: Size, heads: ArrowHeads = "tip", inset = 0): Outline {
  const { w, h } = size
  const { base, tip } = headLengths(size, heads)
  const top = h / 4
  const bottom = (h * 3) / 4
  const right =
    tip > 0
      ? [
          { x: w - tip, y: top },
          { x: w - tip, y: inset },
          { x: w - inset, y: h / 2 },
          { x: w - tip, y: h - inset },
          { x: w - tip, y: bottom },
        ]
      : [
          { x: w - inset, y: top },
          { x: w - inset, y: bottom },
        ]
  const left =
    base > 0
      ? [
          { x: base, y: bottom },
          { x: base, y: h - inset },
          { x: inset, y: h / 2 },
          { x: base, y: inset },
          { x: base, y: top },
        ]
      : [
          { x: inset, y: bottom },
          { x: inset, y: top },
        ]
  return { kind: "polygon", points: [...right, ...left] }
}

// 字（文字の装飾を読み、改行は空白にしてつなぐ）を高さ h の矢印の字の大きさで 1 行に描く幅（px）
const textWidthAt = (text: string, h: number): number =>
  Math.ceil(richWidth(joinedRich(text, "rich-heads"), { size: arrowFontSize(h), weight: 400 }))

// 字を切らずに出す長さ（字の幅・左右の余白・矢じり）
export function arrowFitLength(text: string, h: number, heads: ArrowHeads = "tip"): number {
  const shaft = Math.max(EMPTY_SHAFT, textWidthAt(text, h) + arrowFontSize(h))
  return Math.ceil(shaft + (h / 2) * (heads === "both" ? 2 : 1))
}

// 大きさ size の矢印で、字が … で切れるか
export const arrowTextCut = (text: string, size: Size, heads: ArrowHeads = "tip"): boolean =>
  text !== "" && textWidthAt(text, size.h) > arrowTextArea(size, heads).w
