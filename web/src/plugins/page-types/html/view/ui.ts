// HTML のページのビュー: 紙の幅の枠に文書を描く。右クリックでメニュー（page-context）を開く
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { PAGE_CONTEXT } from "../html"
import { HtmlView } from "./HtmlView"

export const HTML_VIEW = {
  view: HtmlView,
  contextMenus: [PAGE_CONTEXT],
} as const satisfies PresentationViewDef
