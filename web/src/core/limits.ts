// 書き込みの量の上限: ページ 1 枚・レコード 1 件の大きさ、ページの中のアイテムの数、アクションの引数の大きさ。
// 上限は書き込みの入口の決まりで、perform が断る。読む所では見ない（前から在る大きな物は読める）。上限を超えた物でも、増やさない書き込みは通す

import { connectorsOf, type ItemPage, slideOf, walkShapes } from "./placed"
import type { Page } from "./schema/page"

// ページ 1 枚のデータ（JSON の UTF-8 のバイト数）
export const PAGE_BYTES_MAX = 4 << 20
// ページの中のアイテム（どの深さの形・つなぐもの・形だけの並びの形）の数
export const PAGE_ITEMS_MAX = 500
// レコード 1 件のデータ（JSON の UTF-8 のバイト数）
export const RECORD_BYTES_MAX = 1 << 20
// 1 回のアクションの引数（JSON の UTF-8 のバイト数）
export const ARGS_BYTES_MAX = 4 << 20

// 値を JSON にした UTF-8 のバイト数が max を超えるか（JSON にできない値は超えないとする。形の確かめが断る）
export function jsonOver(value: unknown, max: number): boolean {
  let text: string | undefined
  try {
    text = JSON.stringify(value)
  } catch {
    return false
  }
  if (text === undefined || text.length <= max / 3) return false
  if (text.length > max) return true
  return utf8Bytes(text) > max
}

// UTF-8 にしたバイト数（サロゲートの組は 4 バイト）。ホストのエンジン（goja）では JS の繰り返しが遅いので、組み込みの関数で数える
// （encodeURIComponent は対にならないサロゲートで投げるので、そのときだけ 1 字ずつ数える）
function utf8Bytes(text: string): number {
  try {
    return unescape(encodeURIComponent(text)).length
  } catch {
    return utf8BytesByChar(text)
  }
}

function utf8BytesByChar(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x80) n += 1
    else if (c < 0x800) n += 2
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
      n += 4
      i++
    } else n += 3
  }
  return n
}

// ページの中のアイテムの数（どの深さの形・つなぐもの・形だけの並びの形）
export function itemCountOf(page: Page): number {
  const p = page as ItemPage
  return walkShapes(p).length + connectorsOf(p).length + walkShapes({ ...p, items: slideOf(p) }).length
}

// ページ after が上限を超えて増えたか（前 before が無ければ新しいページ）: 大きさかアイテムの数が上限を超え、前より増えた
export function pageGrewPastLimits(before: Page | undefined, after: Page): boolean {
  if (before === after) return false
  const items = itemCountOf(after)
  if (items > PAGE_ITEMS_MAX && (before === undefined || items > itemCountOf(before))) return true
  return jsonOver(after, PAGE_BYTES_MAX) && (before === undefined || grew(before, after))
}

// レコード after が上限を超えて増えたか（前 before が無い・消したなら新しいレコード）
export function recordGrewPastLimit(before: unknown, after: unknown): boolean {
  if (before === after || !jsonOver(after, RECORD_BYTES_MAX)) return false
  return typeof before !== "object" || before === null || grew(before, after)
}

// 上限を超えた物が、前より大きくなったか（上限と同じ、JSON の UTF-8 のバイト数で比べる）
const grew = (before: unknown, after: unknown): boolean =>
  utf8Bytes(JSON.stringify(after) ?? "") > utf8Bytes(JSON.stringify(before) ?? "")
