// HTML の書き出し: 印刷プレビューで並べた紙（刷る物 PrintOutput が描いた物）を写し、ページタブ（並べるエントリ 1 つが 1 つ。バインダは中のページをまとめて 1 つ）
// ごとに分けて、読むだけの HTML のファイル 1 つにし、ブラウザのダウンロードで落とす。ファイルの名前は、ブック名（バインダ名。ブックの外のページ 1 枚はページ名）

import { useCallback } from "react"
import { NO_NAME } from "../../../core/entry-titles"
import { matomezuError, problem } from "../../../core/errors"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useInstance, useMatomezuState } from "../../../ui/store-context"
import { settingValue } from "../book-settings"
import { kit } from "../kit"
import { safeFileName } from "../window-io/file-name"
import { exportDocumentHtml, viewerScript } from "./export-html"
import { captureOutput } from "./export-html-capture"
import { exportViewer } from "./export-html-viewer"
import { exportTabsOf, sheetsByTab } from "./export-tabs"
import type { PreviewedEntry } from "./previewed"
import { PRINT_OUTPUT_ATTR } from "./print-pages"
import { PRINT_PREVIEW_FLOW } from "./settings"

// 書き出す関数（printed は参照を指す先に替えた、印刷プレビューで開いているステージエントリ）。刷る物が無いか、写せないか、落とせなければ投げる
export function useExportHtml(): (printed: PreviewedEntry) => Promise<void> {
  const instance = useInstance()
  const catalog = useCatalog().core
  const lang = useMatomezuState(s => s.lang)
  const t = useMessages(kit)
  return useCallback(
    async printed => {
      const output = document.querySelector<HTMLElement>(`[${PRINT_OUTPUT_ATTR}]`)
      if (!output) throw matomezuError(problem("E169"))
      const tabs = exportTabsOf(printed)
      const title = printed.name !== NO_NAME ? printed.name : (tabs[0]?.title ?? "")
      const labels = {
        zoomOut: t("Zoom out"),
        zoomIn: t("Zoom in"),
        fitWidth: t("Fit to width"),
        fitAll: t("Fit all"),
        tabs: t("Pages"),
      }
      const shownText = [title, ...tabs.map(tab => tab.title), ...Object.values(labels), "－＋0123456789%"].join("")
      const captured = await captureOutput(output, url => instance.readFile(url), instance.fontsCss, shownText)
      const script = viewerScript(exportViewer)
      const html = exportDocumentHtml({
        title,
        lang,
        htmlAttributes: captured.htmlAttributes,
        css: captured.css,
        fonts: captured.fonts,
        worldStyle: captured.worldStyle,
        flow: settingValue(catalog, printed.holder, PRINT_PREVIEW_FLOW) === "row" ? "row" : "column",
        tabs: sheetsByTab(tabs, captured.sheets),
        labels,
        script,
        scriptHash: await scriptHashOf(script),
      })
      instance.downloadFile(`${fileName(title)}.html`, new Blob([html], { type: "text/html;charset=utf-8" }))
    },
    [instance, catalog, lang, t],
  )
}

// ファイルの名前（使えない字は _ に替える）。空なら page
const fileName = (title: string): string => safeFileName(title).trim() || "page"

// 文の sha256 を base64 で（CSP のハッシュ）
async function scriptHashOf(script: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(script))
  let binary = ""
  for (const b of new Uint8Array(digest)) binary += String.fromCharCode(b)
  return btoa(binary)
}
