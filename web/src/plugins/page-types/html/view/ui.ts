// HTML のページのビュー: 紙の幅の枠に文書を描く。印刷では、測るだけのビューと印刷区画 1 つのビューが描く（HtmlPrint.tsx）。右クリックでメニュー（page-context）を開く
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { PAGE_CONTEXT } from "../html"
import { HtmlMeasure, HtmlSheet } from "./HtmlPrint"
import { HtmlView } from "./HtmlView"

export const HTML_VIEW = {
  view: HtmlView,
  printSheet: HtmlSheet,
  printMeasure: HtmlMeasure,
  contextMenus: [PAGE_CONTEXT],
} as const satisfies PresentationViewDef
