// フッタメニューのスロットの名前（base の ui で、core/catalog.ts の SlotTable に書き足す）。どれも、何も渡さない。
// 左から、地図（ミニマップと拡大縮小）・分割（画面を分割・分割をやめる）・履歴（元に戻す・やり直す）・基本（設定・背景・印刷プレビュー）を並べ、
// 残りの幅の真ん中にブックの道具（ページのタイプごとのツールとスクラップトレイ）、右端にコントロールセンターを置く（BookName.tsx）
import { kit } from "../kit"

const FOOTER_MENU_MAP = kit.name("footer-menu-map")
const FOOTER_MENU_SPLIT = kit.name("footer-menu-split")
const FOOTER_MENU_HISTORY = kit.name("footer-menu-history")
const FOOTER_MENU_BASICS = kit.name("footer-menu-basics")
export const FOOTER_MENU_BOOK_TOOLS = kit.name("footer-menu-book-tools")
export const FOOTER_MENU_END = kit.name("footer-menu-end")
// 左に並べるスロット（この順）
export const FOOTER_MENU_LEFT_SLOTS = [
  FOOTER_MENU_MAP,
  FOOTER_MENU_SPLIT,
  FOOTER_MENU_HISTORY,
  FOOTER_MENU_BASICS,
] as const
export const FOOTER_MENU_SLOTS = [...FOOTER_MENU_LEFT_SLOTS, FOOTER_MENU_BOOK_TOOLS, FOOTER_MENU_END] as const
