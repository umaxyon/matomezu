// スクラップのプレビューのダイアログ（preview.ts）。置けるとき（places）は、置く先のステージに開き、置く先のページ全体を収める倍率にする。
// スクラップを掴むとダイアログを閉じて置こうとする（離した所で置くのは carry.tsx）。［スクリーンに戻る］は置かずに書庫と倍率を戻し、［キャンセル］（Esc・外を押す）はブックに残って倍率だけを戻す。
// 可変ページにできるタイプなら、可変ページかのトグルを出し、押したときにページを変える。
// 置けないときは、書庫のスクリーンに開き、見るだけ（元のページを開く・消す・閉じる）
import { useEffect, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { openablePage } from "../../../core/library"
import { NO_RECORD } from "../../../core/records"
import { NO_PAGE, NO_PLACING } from "../../../core/stage"
import { stageIn } from "../../../core/window"
import { usePluginStateAt, useResetPluginStateAt, useUpdatePluginStateAt } from "../../../ui/at-hooks"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useRecord } from "../../../ui/record-hooks"
import { useStageId } from "../../../ui/scope"
import { useCatalog, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { useActions, useAllowedOn, usePage } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useReadNaming } from "../library/hooks"
import { PAGE_UPDATE } from "../pages"
import { canGrow, paperSize } from "../place/grow"
import { useCanPlace } from "../toolbox/use-can-place"
import { refusalMessage } from "../utils/refusal"
import { showBookInUpperRow } from "../window/lower-row"
import { SPLIT_ROWS, withWide } from "../window/split"
import { fitView, moveHere } from "../zoom"
import { useScrapFrame } from "./frame"
import { pagePlaceOf } from "./page-place"
import { SCRAP_PREVIEW, type ScrapPreviewArgs } from "./preview"
import styles from "./ScrapPreviewDialog.module.css"
import { ScrapView } from "./ScrapView"
import { SCRAP, SCRAP_REMOVE, type Scrap, scrapSize, scrapToPlace } from "./scrap"

// ダイアログの中の絵の大きさの上限（px）
const PREVIEW_W = 560
const PREVIEW_H = 400

export function ScrapPreviewDialog({ args, onClose }: DialogProps<ScrapPreviewArgs>) {
  const found = useRecord(SCRAP.id, args.record)
  const scrap: Scrap | null = found === NO_RECORD ? null : { page: found.page, area: found.area, scale: found.scale }
  return args.places ? (
    <PlaceDialog scrap={scrap} onClose={onClose} />
  ) : (
    <LookDialog record={args.record} library={args.library} scrap={scrap} onClose={onClose} />
  )
}

// スクラップ scrap の絵を、上限に収まる倍率で描く（中を押せば onGrab）
function Picture({ scrap, onGrab }: { scrap: Scrap; onGrab?: (e: React.PointerEvent) => void }) {
  const size = scrapSize(scrap)
  const fit = Math.min(1, PREVIEW_W / size.w, PREVIEW_H / size.h)
  return (
    <div className={styles.stage}>
      <span
        className={styles.picture}
        data-scrap-preview-picture
        data-grabs={onGrab ? "true" : undefined}
        style={{ width: size.w * fit, height: size.h * fit }}
        onPointerDown={onGrab}
      >
        <span className={styles.scaled} style={{ transform: `scale(${fit})` }}>
          <ScrapView scrap={scrap} zoom={fit} />
        </span>
      </span>
    </div>
  )
}

// スクラップのページの「ブック名 › ページ名」
function usePlaceLabel(scrap: Scrap | null): string {
  const t = useMessages(kit)
  const naming = useReadNaming()
  return useMatomezuState(s => {
    const at = scrap ? pagePlaceOf(s, scrap.page, naming()) : undefined
    if (!at) return t("No Data")
    return at.within === undefined ? at.title : `${at.within.title} › ${at.title}`
  })
}

// 置く先のステージで開くダイアログ
function PlaceDialog({ scrap, onClose }: { scrap: Scrap | null; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const stage = useStageId()
  const read = useReadState()
  const store = useStoreActions()
  const actions = useActions()
  const frame = useScrapFrame()
  const canPlace = useCanPlace()
  const page = usePage()
  const state = usePluginStateAt(kit, SCRAP_PREVIEW, stage)
  const update = useUpdatePluginStateAt(kit, SCRAP_PREVIEW)
  const reset = useResetPluginStateAt(kit, SCRAP_PREVIEW)
  const label = usePlaceLabel(scrap)
  const shown = state === NO_STATE ? undefined : state
  // 置く先のページ全体を、表示領域に収める（書庫を引っ込めて表示領域が変わったときと、可変ページを変えたときにも収め直す）
  const view = useMatomezuState(useShallow(s => stageIn(s.window, stage)?.view ?? null))
  const extent = page === NO_PAGE ? null : paperSize(catalog, page)
  // 収め直す印（表示領域と紙の大きさ。どちらかが無ければ null）
  const fitKey = view && extent ? `${view.w}x${view.h}:${extent.w}x${extent.h}` : null
  useEffect(() => {
    if (fitKey === null) return
    const now = stageIn(read().window, stage)
    if (now) moveHere(actions, now, fitView(now))
  }, [fitKey, read, stage, actions])
  // 開く前の見え方に戻す
  const restoreView = () => {
    const now = stageIn(read().window, stage)
    if (now && shown) moveHere(actions, now, shown.back)
  }
  const cancel = () => {
    restoreView()
    reset(stage)
    onClose()
  }
  const backToScreen = () => {
    restoreView()
    if (shown) {
      store.setScreenArrangement(SPLIT_ROWS.id, withWide(read().window.arrangementValue, undefined))
      store.makeScreenCurrent(shown.library)
    }
    reset(stage)
    onClose()
  }
  const grab = (e: React.PointerEvent) => {
    if (e.button !== 0 || !scrap || frame === null || !canPlace || page === NO_PAGE) return
    e.preventDefault()
    const props = scrapToPlace(scrap, paperSize(catalog, page))
    // 同じ物を置こうとしていれば、togglePlacing はやめてしまうので、先にやめておく
    if (read().window && stageIn(read().window, stage)?.placing !== NO_PLACING) actions.stopPlacing()
    actions.togglePlacing(frame, props)
    update(stage, now => (now === NO_STATE ? now : { ...now, carrying: true }))
    onClose()
  }
  const grows = page !== NO_PAGE && canGrow(catalog, page.type)
  const growing = page !== NO_PAGE && page.grows !== undefined
  const toggleGrows = () => {
    if (page === NO_PAGE) return
    const done = actions.perform(PAGE_UPDATE.id, { grows: !growing }, { page: page.id })
    if (!done.ok)
      actions.showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Variable page")) })
  }
  return (
    <Dialog
      title={label}
      width={PREVIEW_W + 48}
      onClose={cancel}
      aside={
        grows ? (
          <label className={styles.grows}>
            <input type="checkbox" checked={growing} onChange={toggleGrows} data-scrap-preview-grows />
            {t("Variable page")}
          </label>
        ) : undefined
      }
      actions={
        <>
          <ActionButton onClick={backToScreen}>{t("Back to the screen")}</ActionButton>
          <ActionButton onClick={cancel}>{t("Cancel")}</ActionButton>
        </>
      }
    >
      {scrap ? <Picture scrap={scrap} onGrab={canPlace ? grab : undefined} /> : <p>{t("No Data")}</p>}
      <p className={styles.hint}>{t("Drag it onto the page")}</p>
    </Dialog>
  )
}

// 書庫のスクリーンで開く、見るだけのダイアログ
function LookDialog({
  record,
  library,
  scrap,
  onClose,
}: {
  record: string
  library: string
  scrap: Scrap | null
  onClose: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const read = useReadState()
  const store = useStoreActions()
  const { perform, showToast } = useActions()
  const label = usePlaceLabel(scrap)
  const removable = useAllowedOn(SCRAP_REMOVE.id, {}, { record }).ok
  const outermost = useMatomezuState(s => (scrap ? (openablePage(s, scrap.page)?.outermost.id ?? null) : null))
  const [asking, setAsking] = useState(false)
  const openOriginal = () => {
    if (!scrap || outermost === null) return
    const stage = showBookInUpperRow(store, () => read().window, library, outermost)
    store.openPageById(stage, scrap.page)
    onClose()
  }
  const remove = () => {
    setAsking(false)
    const done = perform(SCRAP_REMOVE.id, {}, { record })
    if (!done.ok) showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Remove a scrap")) })
    else onClose()
  }
  return (
    <Dialog
      title={label}
      width={PREVIEW_W + 48}
      onClose={onClose}
      actions={
        <>
          <ActionButton disabled={outermost === null} onClick={openOriginal}>
            {t("Open the original page")}
          </ActionButton>
          <ActionButton disabled={!removable} onClick={() => setAsking(true)}>
            {t("Remove a scrap")}
          </ActionButton>
          <ActionButton onClick={onClose}>{t("Close")}</ActionButton>
        </>
      }
    >
      {scrap ? <Picture scrap={scrap} /> : <p>{t("No Data")}</p>}
      {asking && (
        <Confirm
          message={t("Remove this scrap from the tray?")}
          ok={t("Remove a scrap")}
          cancel={t("Cancel")}
          onOk={remove}
          onCancel={() => setAsking(false)}
        />
      )}
    </Dialog>
  )
}
