// 印刷区画 1 つの中身: レイヤー（スロット sheet-layers）を下から重ねて描く。ページの中身（ページのタイプのプレゼンテーションの printSheet）は、ウィジェット sheet-content が描く。
// 印刷プレビューと印刷と、ページ一覧のサムネイルが使う（描く物が同じになる）
import { pageType } from "../../../core/core-catalog"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { Slot } from "../../../ui/Slot"
import { useZoomHere } from "../../../ui/scope"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { SHEET_LAYERS } from "../workspace/slots"
import type { PrintSheetProps } from "./PrintPreviewView"

// 倍率は、描いている場所（ui/scope.tsx）の倍率を渡す
export function SheetLayers(props: Omit<PrintSheetProps, "zoom">) {
  const zoom = useZoomHere()
  return <Slot name={SHEET_LAYERS} props={{ ...props, zoom }} />
}

// ページの中身のレイヤー: ページのタイプのプレゼンテーションの印刷区画 1 つのビュー（無ければ白紙）
// 印刷区画のビューが投げたら、その印刷区画にだけ止めた印を出す
export function SheetContent(props: PrintSheetProps) {
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const presentation = pageType(catalog, props.page.type).presentation
  const Sheet = ui.presentationViews.get(presentation)?.printSheet
  if (!Sheet) return null
  const plugin = ui.presentationOwners.get(presentation) ?? presentation
  return (
    <PluginViewBoundary origin={{ plugin, kind: kit.name("print-sheet"), id: presentation }}>
      <Sheet {...props} />
    </PluginViewBoundary>
  )
}
