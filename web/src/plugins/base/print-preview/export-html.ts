// HTML の書き出しの文書を組む: 写した紙（印刷区画 1 つずつの HTML）を、ページタブごとに並べ、写した見た目（CSS）と字とスクリプト（ページタブ・ドラッグ・拡大縮小。export-html-viewer.tsx）を入れた、
// 読むだけの HTML のファイル 1 つにする。外の物は何も読まない（CSP で止める。画像と字は data: で中に入れる）。スクリプトはそれだけ（ハッシュで許す）。
// 紙の並びは、印刷プレビューの並べ方（縦・横）。狭い画面（スマホ）では縦。刷ると、全部のタブの紙を 1 枚ずつ刷る

import { pageFontFamily } from "../text/page-font"
import type { SheetFlow } from "./settings"

// 書き出す物
export interface ExportDocument {
  title: string // 上に出す名前（ブック名・バインダ名・ページ名）と文書のタイトル
  lang: string
  htmlAttributes: readonly (readonly [string, string])[] // 画面の文書の html の属性（スキンと明暗の印。lang は lang で替える）
  css: string // 写した見た目
  fonts: string // 写した字の @font-face
  worldStyle: string // 紙を並べる面の style（ページの見た目の値）
  flow: SheetFlow
  tabs: readonly { title: string; sheets: readonly string[] }[] // ページタブ（並びの順）と、そのタブの紙の HTML
  labels: { zoomOut: string; zoomIn: string; fitWidth: string; fitAll: string; tabs: string }
  script: string // スクリプト
  scriptHash: string // スクリプトの sha256（base64）
}

export function exportDocumentHtml(d: ExportDocument): string {
  const csp = [
    "default-src 'none'",
    "img-src data:",
    "font-src data:",
    "style-src 'unsafe-inline'",
    `script-src 'sha256-${d.scriptHash}'`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ")
  // 窓の言語と字体の並び（page-font のウィジェットが html に置く --page-font）は写さない（書き出しの言語と並びは body に書く）
  const attrs = attributesText(
    d.htmlAttributes.flatMap(([name, value]) => {
      if (name === "lang") return []
      if (name !== "style") return [[name, value] as const]
      const kept = value
        .split(";")
        .filter(decl => decl.trim() !== "" && !/^\s*--page-font\s*:/.test(decl))
        .join(";")
      return kept === "" ? [] : [[name, kept] as const]
    }),
  )
  const tabs =
    d.tabs.length > 1
      ? `<nav class="mz-tabs" role="tablist" aria-label="${attr(d.labels.tabs)}">${d.tabs
          .map((t, i) => `<button type="button" role="tab" data-tab="${i}">${text(t.title)}</button>`)
          .join("")}</nav>`
      : ""
  const sheets = d.tabs
    .map(
      (t, i) =>
        `<section class="mz-tab mz-flow-${d.flow}" data-tab="${i}"${i > 0 ? " hidden" : ""}>${t.sheets.join("")}</section>`,
    )
    .join("")
  const zoom = [
    `<button type="button" data-zoom="out" aria-label="${attr(d.labels.zoomOut)}">－</button>`,
    "<output>100%</output>",
    `<button type="button" data-zoom="in" aria-label="${attr(d.labels.zoomIn)}">＋</button>`,
    `<button type="button" data-zoom="width">${text(d.labels.fitWidth)}</button>`,
    `<button type="button" data-zoom="all">${text(d.labels.fitAll)}</button>`,
  ].join("")
  return [
    `<!doctype html><html lang="${attr(d.lang)}"${attrs}><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta http-equiv="Content-Security-Policy" content="${attr(csp)}">`,
    `<title>${text(d.title)}</title>`,
    `<style>${styleText(d.fonts)}</style><style>${styleText(d.css)}</style><style>${VIEWER_CSS}</style></head>`,
    `<body class="mz-export" style="${attr(`--page-font: ${pageFontFamily(d.lang)}`)}"><header class="mz-head"><div class="mz-title">${text(d.title)}</div>${tabs}</header>`,
    `<main class="mz-view"><div class="mz-world" style="${attr(d.worldStyle)}">${sheets}</div></main>`,
    `<div class="mz-zoom">${zoom}</div>`,
    `<script>${d.script}</script></body></html>`,
  ].join("")
}

// スクリプト（関数 viewer をそのまま呼ぶ文）
export const viewerScript = (viewer: () => void): string => `(${viewer.toString()})()`

const text = (s: string): string => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const attr = (s: string): string => text(s).replaceAll('"', "&quot;")
// style の中身が style を閉じないように
export const styleText = (css: string): string => css.replaceAll(/<\/style/gi, "<\\/style")
// 要素の属性（名前と値）を、タグに書く文字にする（頭に空白）
export const attributesText = (attrs: readonly (readonly [string, string])[]): string =>
  attrs.map(([name, value]) => ` ${name}="${attr(value)}"`).join("")

// ページタブと拡大縮小の帯の見た目（画面の見た目の後ろに置き、画面の html・body の決まりより強くする）。
// 色は写した画面のスキンの CSS 変数で、無いときの色を添える
const VIEWER_CSS = `
html, body { margin: 0 !important; height: 100% !important; overflow: hidden !important; background: var(--skin-stage, #e6e8ec) !important; }
body.mz-export { display: flex; flex-direction: column; font-family: var(--page-font); font-size: 14px; color: var(--skin-text, #222); }
.mz-head { flex: none; display: flex; align-items: flex-end; gap: 16px; min-height: 40px; padding: 0 12px; background: var(--skin-surface-raised, #fafafa); border-bottom: 1px solid var(--skin-border, #ccc); }
.mz-title { align-self: center; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 30%; }
.mz-tabs { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: thin; min-width: 0; }
.mz-tabs button { flex: none; font: inherit; color: var(--skin-text-muted, #555); background: var(--skin-btn, #e9e9e9); border: 1px solid var(--skin-border, #bbb); border-bottom: none; border-radius: 6px 6px 0 0; padding: 6px 14px; margin-top: 6px; white-space: nowrap; cursor: pointer; }
.mz-tabs button[aria-selected="true"] { color: var(--skin-text, #222); background: var(--skin-surface, #fff); border-color: var(--skin-border-strong, #888); }
.mz-view { position: relative; flex: 1; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
.mz-view.mz-grabbing { cursor: grabbing; }
.mz-view.mz-link { cursor: pointer; }
.mz-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.mz-world * { -webkit-user-drag: none; }
.mz-world iframe { pointer-events: none; }
.mz-tab { display: flex; align-items: flex-start; gap: 24px; padding: 24px; width: max-content; }
.mz-tab[hidden] { display: none; }
.mz-flow-column { flex-direction: column; }
.mz-flow-row { flex-direction: row; }
.mz-tab > * { flex: none; box-shadow: var(--skin-shadow-2, 0 1px 4px rgba(0, 0, 0, 0.25)); }
.mz-zoom { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; padding: 2px 10px; background: var(--skin-surface, #fff); border: 1px solid var(--skin-border-strong, #999); border-radius: 18px; box-shadow: var(--skin-shadow-2, 0 1px 4px rgba(0, 0, 0, 0.2)); white-space: nowrap; }
.mz-zoom button { font: inherit; color: inherit; background: none; border: none; border-radius: 4px; padding: 6px 8px; cursor: pointer; }
.mz-zoom button:hover { background: var(--skin-btn-hover, #eee); }
.mz-zoom output { min-width: 3.5em; text-align: center; }
@media (max-width: 600px) {
  .mz-head { flex-direction: column; align-items: stretch; gap: 0; padding: 0; }
  .mz-title { align-self: stretch; max-width: none; padding: 4px 10px; font-size: 13px; }
  .mz-tabs { padding: 0 4px; }
  .mz-tabs button { padding: 4px 12px; font-size: 13px; }
  .mz-flow-row { flex-direction: column; }
  .mz-tab { gap: 12px; padding: 12px; }
  .mz-zoom { bottom: 12px; font-size: 12px; }
  .mz-zoom [data-zoom="all"] { display: none; }
}
@media print {
  html, body { height: auto !important; overflow: visible !important; background: none !important; }
  body.mz-export { display: block; }
  .mz-head, .mz-zoom { display: none; }
  .mz-view { overflow: visible; }
  .mz-world { position: static; transform: none !important; }
  .mz-tab, .mz-tab[hidden] { display: block; padding: 0; }
  .mz-tab > * { box-shadow: none; }
  .mz-tab > * + *, .mz-tab + .mz-tab > :first-child { break-before: page; }
}
`
