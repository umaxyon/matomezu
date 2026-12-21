// 印刷の前のチェックの右サイドパネルの中身（ウィジェット print-check-panel）: 印刷区画の境目をまたいだ形があって印刷プレビューを開けないとき、
// 直してほしいと知らせ、またいだ形のバッジを並べる（押すとその形へ）。印刷区画より大きい形は、紙の境目で切れると添えて並べる。
// またいだ形が無くなれば、印刷プレビューを開くボタンを出す。確かめるのも開くのも、開こうとした印刷範囲（右サイドパネルの開いている物が持つ）
import { WHOLE_RANGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { NO_RIGHT_SIDE_PANEL, useOpenRightSidePanel, useRightSidePanel } from "../right-side-panel/hooks"
import { PRINT_PREVIEW_OPEN } from "."
import { entryCrossings } from "./entry-sheets"
import styles from "./PrintPreviewPanel.module.css"
import { checkedRangeOf, PRINT_CHECK_PANEL_ID, printCheckOpen } from "./panel-id"
import { ShapeBadges } from "./ShapeBadges"
import { usePreviewedIn, useWholePreviewed } from "./usePreviewed"

export function PrintCheckPanel() {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const whole = useWholePreviewed()
  const open = useRightSidePanel()
  const mine = open !== NO_RIGHT_SIDE_PANEL && open.widget === PRINT_CHECK_PANEL_ID
  const range = mine && whole ? checkedRangeOf(open.subject, whole.id) : WHOLE_RANGE
  const previewed = usePreviewedIn(range)
  const reopen = useOpenRightSidePanel()
  const preview = useCommand(PRINT_PREVIEW_OPEN.id)
  const { openPrintPreview } = useActions()
  if (!previewed || !mine) return null
  const found = entryCrossings(catalog, previewed)
  const crossing = found.flatMap(f => f.crossing.map(id => ({ page: f.page, id })))
  const oversized = found.flatMap(f => f.oversized.map(id => ({ page: f.page, id })))
  // ほかのページの形へ移ると右サイドパネルは閉じるので、開き直す
  const keep = () => reopen(printCheckOpen(previewed.id, range))
  return (
    <div className={styles.panel}>
      <div className={styles.head}>{t("Print preview")}</div>
      {crossing.length > 0 ? (
        <>
          <p className={styles.message}>{t("Fix the boxes that cross print areas")}</p>
          <ShapeBadges shapes={crossing} label="Boxes that cross print areas" opened={keep} />
        </>
      ) : (
        <button
          type="button"
          className={styles.action}
          disabled={!preview.enabled}
          onClick={() => openPrintPreview(range)}
        >
          {t("Open the print preview")}
        </button>
      )}
      {oversized.length > 0 && (
        <>
          <p className={styles.note}>{t("Larger than a print area, so cut at the sheet edges")}</p>
          <ShapeBadges shapes={oversized} label="Boxes larger than a print area" opened={keep} />
        </>
      )}
    </div>
  )
}
