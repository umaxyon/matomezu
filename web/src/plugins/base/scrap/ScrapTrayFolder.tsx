// スクラップトレイ（書庫のシステムフォルダ）を書庫の画面で開いたときに、中身の代わりに出す一覧: 利用者が切り抜いたスクラップを、切り抜いた新しい順に、決まった大きさのサムネイルで並べる。
// 押すとプレビューのダイアログを開く（preview.ts）。上下に並んだブックスクリーンのカレントのステージに置けるなら置く形で、置けなければ見るだけで

import { NO_PAGE_TYPE, NO_STAGE, shownType } from "../../../core/stage"
import { screenOfStage, stageIn } from "../../../core/window"
import { useSetPluginStateAt, useStageAt } from "../../../ui/at-hooks"
import { useMessages } from "../../../ui/i18n"
import { useRecords } from "../../../ui/record-hooks"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useCatalog, useInstance, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { kit } from "../kit"
import { useReadNaming } from "../library/hooks"
import { OneLineText } from "../text/OneLineText"
import { placesHere } from "../toolbox/toolbox"
import { stageAboveLower } from "../window/lower-row"
import { SPLIT_ROWS, withWide } from "../window/split"
import { scrapFrameIn } from "."
import { pagePlaceOf } from "./page-place"
import { SCRAP_PREVIEW, SCRAP_PREVIEW_DIALOG } from "./preview"
import styles from "./ScrapTrayFolder.module.css"
import { ScrapView } from "./ScrapView"
import { SCRAP, type Scrap, scrapSize } from "./scrap"

// サムネイルの大きさ（px）
const THUMB_W = 120
const THUMB_H = 90

export function ScrapTrayFolder() {
  const t = useMessages(kit)
  const scraps = useRecords(SCRAP.id, { where: [], order: { key: "cutAt", dir: "desc" } })
  const open = useOpenPreview()
  if (scraps.length === 0) return <p className={styles.empty}>{t("No scraps")}</p>
  return (
    <ul className={styles.grid} aria-label={t("Scrap tray")}>
      {scraps.map(s => (
        <Thumb key={s.id} id={s.id} scrap={{ page: s.page, area: s.area, scale: s.scale }} onOpen={open} />
      ))}
    </ul>
  )
}

function Thumb({ id, scrap, onOpen }: { id: string; scrap: Scrap; onOpen: (record: string) => void }) {
  const t = useMessages(kit)
  const naming = useReadNaming()
  const label = useMatomezuState(s => {
    const at = pagePlaceOf(s, scrap.page, naming())
    if (!at) return t("No Data")
    return at.within === undefined ? at.title : `${at.within.title} › ${at.title}`
  })
  const size = scrapSize(scrap)
  const fit = Math.min(THUMB_W / size.w, THUMB_H / size.h)
  return (
    <li className={styles.cell}>
      <button type="button" className={styles.pick} title={label} data-scrap-thumb={id} onClick={() => onOpen(id)}>
        <span className={styles.thumb} style={{ width: THUMB_W, height: THUMB_H }}>
          <span className={styles.fitted} style={{ width: size.w * fit, height: size.h * fit }}>
            <span className={styles.scaled} style={{ transform: `scale(${fit})` }}>
              <ScrapView scrap={scrap} zoom={fit} />
            </span>
          </span>
        </span>
        <OneLineText className={styles.label} text={label} />
      </button>
    </li>
  )
}

// スクラップのレコードのプレビューを開く関数: 書庫のスクリーンと上下に並んだブックスクリーンのカレントのステージに置けるなら、そのステージの見え方を覚え、
// 書庫を引っ込めて（上の行を窓いっぱいに広げる）そのステージに置く形で開く。置けなければ、書庫のスクリーンに見るだけで開く
function useOpenPreview(): (record: string) => void {
  const catalog = useCatalog().core
  const here = useScreenIdHere()
  const read = useReadState()
  const store = useStoreActions()
  const places = placesHere(useInstance())
  const stage = useMatomezuState(s =>
    here === undefined
      ? NO_STAGE
      : stageAboveLower(
          s.window.screens.map(sc => ({ id: sc.id, currentStage: sc.stages?.current ?? NO_STAGE })),
          s.window.arrangementValue,
          here,
        ),
  )
  const view = useStageAt(stage)
  const type = view === NO_STAGE ? NO_PAGE_TYPE : shownType(view.opened)
  const frame = view !== NO_STAGE && type !== NO_PAGE_TYPE ? scrapFrameIn(catalog, type, view.edits) : null
  const setAt = useSetPluginStateAt(kit, SCRAP_PREVIEW)
  return record => {
    if (here === undefined) return
    const win = read().window
    const now = stageIn(win, stage)
    const upper = screenOfStage(win, stage)?.id
    if (frame === null || !places || !now || upper === undefined) {
      store.openDialog(here, SCRAP_PREVIEW_DIALOG.id, { record, library: here, places: false })
      return
    }
    setAt(stage, { record, library: here, back: { zoom: now.zoom, pan: now.pan }, carrying: false })
    store.setScreenArrangement(SPLIT_ROWS.id, withWide(win.arrangementValue, upper))
    store.makeScreenCurrent(upper)
    store.openDialog(stage, SCRAP_PREVIEW_DIALOG.id, { record, library: here, places: true })
  }
}
