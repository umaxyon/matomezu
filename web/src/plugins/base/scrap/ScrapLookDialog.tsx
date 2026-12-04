// スクラップルックのダイアログ（look.ts）。置けるとき（places）は、置く先のステージに開き、置く先のページ全体を収める倍率にする。
// 四隅のつまみで置く大きさを変えられる（比を保つ。開いている間だけ持つ）。絵は置く先のステージの倍率で、置いたときに見える大きさに描く。
// スクラップを掴むとダイアログを閉じて置こうとする（離した所で置くのは carry.tsx）。［スクリーンに戻る］は置かずに書庫と倍率を戻し、［キャンセル］（Esc・外を押す）はブックに残って倍率だけを戻す。
// 可変ページにできるタイプなら、可変ページかのトグルを出し、押したときにページを変える。
// 置けないときは、書庫のスクリーンに開き、見るだけ（元のページを開く・消す・閉じる）
import { useEffect, useRef, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point, Size } from "../../../core/geom"
import { openablePage } from "../../../core/library"
import { NO_RECORD } from "../../../core/records"
import { NO_PAGE, NO_PLACING, NO_STAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useRecord } from "../../../ui/record-hooks"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import {
  useActions,
  useAllowed,
  useAllowedOn,
  usePage,
  usePerform,
  useReadStage,
  useStage,
  useStageViewSize,
} from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { PAGE_UPDATE } from "../pages"
import { canGrow, paperSize } from "../place/grow"
import { PLACES_ON_RELEASE } from "../toolbox/release"
import { useCanPlace } from "../toolbox/use-can-place"
import { refusalMessage } from "../utils/refusal"
import { fitView, moveHere } from "../zoom"
import { useScrapFrame } from "./frame"
import { SCRAP_LOOK, type ScrapLookArgs } from "./look"
import { useBackToLibrary, useOpenPageInUpperRow } from "./look-screens"
import styles from "./ScrapLookDialog.module.css"
import { ScrapView } from "./ScrapView"
import { SCRAP, SCRAP_REMOVE, type Scrap, scrapScaleForWidth, scrapSize, scrapToPlace } from "./scrap"
import { usePageLabel } from "./use-page-label"

// ダイアログの中の絵の大きさの上限（px）
const LOOK_W = 560
const LOOK_H = 400

export function ScrapLookDialog({ args, onClose }: DialogProps<ScrapLookArgs>) {
  const found = useRecord(SCRAP.id, args.record)
  const scrap: Scrap | null = found === NO_RECORD ? null : { page: found.page, area: found.area, scale: found.scale }
  return args.places ? (
    <PlaceDialog scrap={scrap} onClose={onClose} />
  ) : (
    <LookDialog record={args.record} scrap={scrap} onClose={onClose} />
  )
}

// 四隅のつまみ（向きの符号。右・下が 1）
type Corner = { sx: -1 | 1; sy: -1 | 1 }
const CORNERS: readonly Corner[] = [
  { sx: -1, sy: -1 },
  { sx: 1, sy: -1 },
  { sx: -1, sy: 1 },
  { sx: 1, sy: 1 },
]

// スクラップ scrap の絵を、倍率 zoom（上限に収まらなければ、収まる倍率）で描く。中を押せば onGrab。
// onWidth があれば四隅につまみを出し、引くと比を保った置く大きさの幅（紙の px）を onWidth に渡す。縮めて描いたときは、その倍率を添える
function Picture({
  scrap,
  zoom,
  onGrab,
  onWidth,
}: {
  scrap: Scrap
  zoom: number
  onGrab?: (e: React.PointerEvent) => void
  onWidth?: (w: number) => void
}) {
  const t = useMessages(kit)
  const size = scrapSize(scrap)
  const fit = Math.min(zoom, LOOK_W / size.w, LOOK_H / size.h)
  // 引き始めた所・大きさ・絵の倍率（引く間は、押した時の倍率で直す）
  const drag = useRef<{ corner: Corner; from: Point; size: Size; fit: number; pointer: number } | null>(null)
  const press = (corner: Corner) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { corner, from: { x: e.clientX, y: e.clientY }, size, fit, pointer: e.pointerId }
  }
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId || !onWidth) return
    // 絵は真ん中に寄せて描くので、引いた分の倍だけ大きさが変わる。横と縦で、大きく動いた方に比をそろえる
    const byW = (2 * d.corner.sx * (e.clientX - d.from.x)) / d.fit
    const byH = ((2 * d.corner.sy * (e.clientY - d.from.y)) / d.fit) * (d.size.w / d.size.h)
    onWidth(d.size.w + (Math.abs(byW) >= Math.abs(byH) ? byW : byH))
  }
  const release = (e: React.PointerEvent<HTMLElement>) => {
    if (drag.current?.pointer === e.pointerId) drag.current = null
  }
  return (
    <>
      <div className={styles.stage}>
        <span className={styles.frame} style={{ width: size.w * fit, height: size.h * fit }}>
          <span
            className={styles.picture}
            data-scrap-look-picture
            data-grabs={onGrab ? "true" : undefined}
            onPointerDown={onGrab}
          >
            <span className={styles.scaled} style={{ transform: `scale(${fit})` }}>
              <ScrapView scrap={scrap} zoom={fit} />
            </span>
          </span>
          {onWidth &&
            CORNERS.map(c => (
              <span
                key={`${c.sx},${c.sy}`}
                className={styles.grip}
                data-scrap-look-grip={`${c.sx},${c.sy}`}
                style={{ left: `${(c.sx + 1) * 50}%`, top: `${(c.sy + 1) * 50}%` }}
                onPointerDown={press(c)}
                onPointerMove={move}
                onPointerUp={release}
                onPointerCancel={release}
              />
            ))}
        </span>
      </div>
      {onWidth && fit < zoom && (
        <p className={styles.hint} data-scrap-look-shrunk>
          {t("Shown at {percent}% of its size on the page", { percent: Math.round((fit / zoom) * 100) })}
        </p>
      )}
    </>
  )
}

// 置く先のステージで開くダイアログ
function PlaceDialog({ scrap, onClose }: { scrap: Scrap | null; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const readStage = useReadStage()
  const backToLibrary = useBackToLibrary()
  const actions = useActions()
  const perform = usePerform()
  const frame = useScrapFrame()
  const canPlace = useCanPlace()
  const page = usePage()
  const state = usePluginState(kit, SCRAP_LOOK)
  const setOnRelease = useSetPluginState(kit, PLACES_ON_RELEASE)
  const reset = useResetPluginState(kit, SCRAP_LOOK)
  const label = usePageLabel(scrap?.page ?? null)
  const shown = state === NO_STATE ? undefined : state
  // 置く大きさ: 開いた時は紙の半分に収める倍率。四隅のつまみで変えた幅は、ダイアログを開いている間だけ持ち、倍率はその時の紙に収めて決める
  const stage = useStage()
  const zoom = stage === NO_STAGE ? 1 : stage.zoom
  const [width, setWidth] = useState<number | null>(null)
  // 置く先のページ全体を、表示領域に収める（書庫を引っ込めて表示領域が変わったときと、可変ページを変えたときにも収め直す）
  const viewSize = useStageViewSize()
  const view = viewSize === NO_STAGE ? null : viewSize
  const extent = page === NO_PAGE ? null : paperSize(catalog, page)
  const fitted = scrap && extent ? scrapToPlace(scrap, extent) : scrap
  const placed =
    fitted && extent && width !== null ? { ...fitted, scale: scrapScaleForWidth(fitted.area, width, extent) } : fitted
  const resize = (w: number) => {
    if (placed && extent) setWidth(scrapSize({ ...placed, scale: scrapScaleForWidth(placed.area, w, extent) }).w)
  }
  // 収め直す印（表示領域と紙の大きさ。どちらかが無ければ null）
  const fitKey = view && extent ? `${view.w}x${view.h}:${extent.w}x${extent.h}` : null
  useEffect(() => {
    if (fitKey === null) return
    const now = readStage()
    if (now !== NO_STAGE) moveHere(actions, now, fitView(now))
  }, [fitKey, readStage, actions])
  // 開く前の見え方に戻す
  const restoreView = () => {
    const now = readStage()
    if (now !== NO_STAGE && shown) moveHere(actions, now, shown.back)
  }
  const cancel = () => {
    restoreView()
    reset()
    onClose()
  }
  const backToScreen = () => {
    restoreView()
    backToLibrary()
    reset()
    onClose()
  }
  const grab = (e: React.PointerEvent) => {
    if (e.button !== 0 || !placed || !extent || frame === null || !canPlace) return
    e.preventDefault()
    const props = placed
    // 同じ物を置こうとしていれば、togglePlacing はやめてしまうので、先にやめておく
    const now = readStage()
    if (now !== NO_STAGE && now.placing !== NO_PLACING) actions.stopPlacing()
    actions.togglePlacing(frame, props)
    setOnRelease(true)
    onClose()
  }
  const grows = page !== NO_PAGE && canGrow(catalog, page.type)
  const updatable = useAllowed(PAGE_UPDATE.id, page === NO_PAGE ? undefined : { page: page.id }).ok
  const growing = page !== NO_PAGE && page.grows !== undefined
  const toggleGrows = () => {
    if (page === NO_PAGE) return
    const done = perform(PAGE_UPDATE.id, { grows: !growing }, { page: page.id })
    if (!done.ok)
      actions.showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Variable page")) })
  }
  return (
    <Dialog
      title={label}
      width={LOOK_W + 48}
      onClose={cancel}
      aside={
        grows ? (
          <label className={styles.grows}>
            <input
              type="checkbox"
              checked={growing}
              disabled={!updatable}
              onChange={toggleGrows}
              data-scrap-look-grows
            />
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
      {placed ? (
        <Picture
          scrap={placed}
          zoom={zoom}
          onGrab={canPlace ? grab : undefined}
          onWidth={canPlace ? resize : undefined}
        />
      ) : (
        <p>{t("No Data")}</p>
      )}
      <p className={styles.hint}>{t("Drag it onto the page")}</p>
    </Dialog>
  )
}

// 書庫のスクリーンで開く、見るだけのダイアログ
function LookDialog({ record, scrap, onClose }: { record: string; scrap: Scrap | null; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const openPage = useOpenPageInUpperRow()
  const { perform, showToast } = useActions()
  const label = usePageLabel(scrap?.page ?? null)
  const removable = useAllowedOn(SCRAP_REMOVE.id, {}, { record }).ok
  const outermost = useMatomezuState(s => (scrap ? (openablePage(s, scrap.page)?.outermost.id ?? null) : null))
  const [asking, setAsking] = useState(false)
  const openOriginal = () => {
    if (!scrap || outermost === null) return
    openPage(outermost, scrap.page)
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
      width={LOOK_W + 48}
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
      {scrap ? <Picture scrap={scrap} zoom={1} /> : <p>{t("No Data")}</p>}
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
