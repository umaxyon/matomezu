// 印刷プレビューを開いている間の、右サイドパネルとの付き合いと、表示領域への合わせ方のフック。
// 初めは、並べる向きと交わる辺を表示領域に合わせる（幅に合わせる。print-preview-fit）。右サイドパネルが出て表示領域が狭まり終えてから合わせ、
// そのあと表示領域の大きさが変わっても、倍率を変えていなければ合わせ直す。
// 右サイドパネルに印刷プレビューの中身を出していたのに出さなくなったら（閉じた・ほかの物に替わった）、印刷プレビューを閉じる。
// 初めから出ていなければ（AI が印刷プレビューで開いたときなど）、出す

import { useEffect, useMemo, useRef } from "react"
import { NO_STAGE, NOTHING_OPENED, extentOf as previewArea, WHOLE_RANGE } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import type { StageView } from "../../../core/workspace"
import type { MatomezuState } from "../../../store/state"
import { useCommand } from "../../../ui/commands"
import { useCatalog, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import {
  NO_RIGHT_SIDE_PANEL,
  useOpenRightSidePanelAt,
  useRightSidePanelAt,
  useSidePanelSliding,
} from "../right-side-panel/hooks"
import { PRINT_PREVIEW_FIT } from "."
import { hasCrossing } from "./entry-sheets"
import { PRINT_PREVIEW_PANEL_ID, printCheckOpen } from "./panel-id"
import type { PreviewedEntry } from "./previewed"

// ステージ stage の今の倍率（effect の中で読む）
const zoomOf = (read: () => MatomezuState, stage: string): number | null => stageIn(read().window, stage)?.zoom ?? null

// ステージ id の、ずらす量の範囲を決める広さを知らせたか（並べた広さ）と、表示領域の大きさ（"幅x高さ"。測る前は null）
function useExtent(id: string): { known: boolean; size: string | null } {
  const known = useMatomezuState(s => {
    const st = stageIn(s.window, id)
    return !!st && previewArea(st) !== null
  })
  const size = useMatomezuState(s => {
    const view = stageIn(s.window, id)?.view
    return view ? `${view.w}x${view.h}` : null
  })
  return { known, size }
}

// ステージ id の印刷プレビューの、右サイドパネルに出しているか（shown）と、開いているステージエントリ（opened。何も開いていなければ null）。
// stage は、描いている場所のステージ（NO_STAGE か、その状態）、shownEntry は印刷プレビューで開いているステージエントリ
export function usePreviewFit(id: string, stage: StageView | typeof NO_STAGE, shownEntry: PreviewedEntry | null) {
  const catalog = useCatalog().core
  const read = useReadState()
  const { closePrintPreview } = useStoreActions()
  const panel = useRightSidePanelAt(id)
  const shown = panel !== NO_RIGHT_SIDE_PANEL && panel.widget === PRINT_PREVIEW_PANEL_ID
  // 初めは、並べる向きと交わる辺を表示領域に合わせる（幅に合わせる。print-preview-fit）。右サイドパネルが出て表示領域が狭まり終えてから合わせ、
  // そのあと表示領域の大きさが変わっても、倍率を変えていなければ合わせ直す
  const fit = useCommand(PRINT_PREVIEW_FIT.id)
  const fitRef = useRef(fit)
  fitRef.current = fit
  const sliding = useSidePanelSliding(shown ? id : null)
  const fitted = useRef<{ zoom: number | null; size: string } | null>(null) // 収めたときの倍率と表示領域の大きさ
  const { known, size } = useExtent(id)
  useEffect(() => {
    if (!known || size === null || !shown || sliding) return
    const last = fitted.current
    if (last && (last.size === size || last.zoom !== zoomOf(read, id))) return
    fitRef.current.run()
    fitted.current = { zoom: zoomOf(read, id), size }
  }, [known, size, shown, sliding, id, read])
  const openPanel = useOpenRightSidePanelAt()
  const seen = useRef(false) // 右サイドパネルに中身を出したか
  const opened = stage === NO_STAGE || stage.opened === NOTHING_OPENED ? null : stage.opened
  // 印刷区画の境目をまたいだ形を直してもらうタイプで、印刷範囲の中にまたいだ形があれば（AI が印刷プレビューで開いた・開いている間に AI が動かした・
  // 印刷範囲にまたいだ形のある物を入れた）、印刷プレビューを閉じて、それを知らせる右サイドパネルをその印刷範囲で開く（フッタメニューのボタンと同じ）
  const crossing = useMemo(() => !!shownEntry && hasCrossing(catalog, shownEntry), [catalog, shownEntry])
  const range = stage === NO_STAGE ? WHOLE_RANGE : stage.printRange
  useEffect(() => {
    if (!crossing || !opened || !shownEntry) return
    closePrintPreview(id)
    openPanel(id, printCheckOpen(shownEntry.id, range))
  }, [crossing, id, opened, shownEntry, range, closePrintPreview, openPanel])
  useEffect(() => {
    if (crossing) return
    if (shown) seen.current = true
    else if (seen.current) closePrintPreview(id)
    else if (opened) openPanel(id, { widget: PRINT_PREVIEW_PANEL_ID, subject: opened.outermost.id })
  }, [crossing, shown, id, opened, closePrintPreview, openPanel])
  return { shown, opened }
}
