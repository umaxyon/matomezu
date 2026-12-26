// 刷るときの紙の決まり（見た目を持たない計算）: 並べた印刷区画の大きさごとに名前付きの @page を作り、紙ちょうどの大きさ・余白 0 で刷る
// （紙の大きさは 96dpi で刷ったときの px なので、そのまま CSS の px で書く）。大きさの違う紙が混ざっても、印刷区画ごとにその紙で刷る

import { NO_NAME } from "../../../core/entry-titles"
import type { Size } from "../../../core/geom"

// 大きさ size の印刷区画を刷る @page の名前（CSS の名前は数字で始められないので頭に語を付ける）
export const pageNameOf = (size: Size): string => `sheet-${Math.round(size.w)}x${Math.round(size.h)}`

// 印刷区画の大きさの並び sizes を刷る @page の文（同じ大きさは 1 つにまとめる）
export function pageRules(sizes: readonly Size[]): string {
  const names = new Map(sizes.map(s => [pageNameOf(s), s]))
  return [...names]
    .map(([name, s]) => `@page ${name} { size: ${Math.round(s.w)}px ${Math.round(s.h)}px; margin: 0; }`)
    .join("\n")
}

// 刷る物の入れ物と、下の規則を置く style に付ける印
export const PRINT_OUTPUT_ATTR = "data-print-output"
export const PRINT_ONLY_ATTR = "data-print-only-rules"

// 刷るときは、刷る物の入れ物だけを出し、画面（#root）も、ブラウザの拡張機能などがページに足した要素も、流れの外の大きさ 0 にして、空の紙を足さない
// （足された要素が自分で決めた style より強くするため、important を付ける）。刷る物と一緒に置く。CSS のファイルに置いて「刷る物が在れば」を
// html や body の :has で書くと、画面のどこに要素を足しても、ブラウザが全部の要素のスタイルを計算し直す
export const PRINT_ONLY_RULES = `@media print {
  :root, :root > body { height: auto; background: none; }
  :root > body > :not([${PRINT_OUTPUT_ATTR}]), :root > :not(head):not(body) {
    display: none !important; position: absolute !important; width: 0 !important; height: 0 !important;
    margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: hidden !important;
  }
}`

// 印刷区画の左上に入れる名前と、下の真ん中に入れる印刷区画の番号（入れないなら null）。名前は、ブック名（バインダ名）とページ名の入れる物を「 - 」でつなぐ
// （名前の無いページはブック名だけ。ブック名の無い物（NO_NAME）はページ名だけ）。番号は刷る紙全体の通し番号（index は 0 から）
export function sheetLabels(
  index: number,
  total: number,
  shows: { sheetNumbers: boolean; bookName: boolean; pageName: boolean },
  names: { book: string | typeof NO_NAME; page: string },
): SheetLabels {
  const book = shows.bookName && names.book !== NO_NAME ? names.book : ""
  const title = [book, shows.pageName ? names.page : ""].filter(n => n !== "").join(" - ")
  return {
    number: shows.sheetNumbers ? `${index + 1} / ${total}` : null,
    title: title === "" ? null : title,
  }
}
export interface SheetLabels {
  number: string | null
  title: string | null
}
