// マークダウンのビュー: ペインを並べて描く。印刷では、測るだけのビューと印刷区画 1 つのビューが描く（MarkdownPrint.tsx）。スクラップは、ステージと同じく文書を続けて描く（MarkdownScrap.tsx）。上の行・ペインの見出し・プレビューのペインの右クリックでメニュー（pane-context。並べ方の 4 つを含む）を開く
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { PANE_CONTEXT } from "../markdown"
import { MarkdownMeasure, MarkdownSheet } from "./MarkdownPrint"
import { MarkdownScrap } from "./MarkdownScrap"
import { MarkdownView } from "./MarkdownView"

export const MARKDOWN_VIEW = {
  view: MarkdownView,
  printSheet: MarkdownSheet,
  printMeasure: MarkdownMeasure,
  scrapView: MarkdownScrap,
  contextMenus: [PANE_CONTEXT],
} as const satisfies PresentationViewDef

export { PANE_LAYOUT_ICONS } from "./pane-icons"
export { TabKeySetting } from "./TabKeySetting"
