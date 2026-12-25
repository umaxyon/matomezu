// スクラップトレイ（書庫のシステムフォルダ）を書庫の画面で開いたときに、中身の代わりに出す一覧: 利用者が切り抜いたスクラップを、切り抜いた新しい順に、決まった大きさのサムネイルで並べる。
// 押すとスクラップルックのダイアログを開く（look-open.ts の SCRAP_LOOK_OPEN。書庫のツリーの行を開くのと同じ）。
// 書庫のツリー・書庫の検索でスクラップの行を選んでいれば、そのサムネイルに印を付け、見える所まで送る。
// サムネイルの絵（元のページの中身を丸ごと描く）は、一覧の見える所の NEAR_PX の内に入ってから描く（枠と名前は初めから並べる）

import { memo, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useRecords } from "../../../ui/record-hooks"
import { kit } from "../kit"
import { useSystemFolderPicked } from "../library/folder-view"
import { useScreenRegionRef } from "../stand/anchor-context"
import { OneLineText } from "../text/OneLineText"
import { joinRefs } from "../utils/join-refs"
import { useCameNear } from "../utils/useCameNear"
import { SCRAP_LOOK_OPEN } from "./look-open"
import styles from "./ScrapTrayView.module.css"
import { ScrapView } from "./ScrapView"
import { SCRAP, type Scrap, scrapSize } from "./scrap"
import { usePageLabel } from "./use-page-label"

// サムネイルの大きさ（px）
const THUMB_W = 120
const THUMB_H = 90
// サムネイルの絵を描き始める、一覧の見える所からの近さ（px）: マス 2 行ぶんほど
const NEAR_PX = 2 * THUMB_H

export function ScrapTrayView() {
  const t = useMessages(kit)
  const scraps = useRecords(SCRAP.id, { where: [], order: { key: "cutAt", dir: "desc" } })
  // 開くコマンドの持ち手は描くたびに作り直るので、サムネイルには変わらない関数を渡し、押したときに今の物を呼ぶ（全部のサムネイルを描き直さない）
  const look = useCommand(SCRAP_LOOK_OPEN.id)
  const latest = (record: string) => look.run({ record })
  const openNow = useRef(latest)
  useLayoutEffect(() => {
    openNow.current = latest
  })
  const open = useCallback((record: string) => openNow.current(record), [])
  const grid = useRef<HTMLUListElement>(null)
  const region = useScreenRegionRef(kit.name("scrap-tray"))
  const gridRef = useMemo(
    () =>
      joinRefs<HTMLUListElement | null>(region, el => {
        grid.current = el
      }),
    [region],
  )
  const picked = useSystemFolderPicked()
  if (scraps.length === 0) return <p className={styles.empty}>{t("No scraps")}</p>
  return (
    <ul ref={gridRef} className={styles.grid} aria-label={t("Scrap tray")}>
      {scraps.map(s => (
        <Thumb key={s.id} id={s.id} scrap={s} grid={grid} picked={s.id === picked} onOpen={open} />
      ))}
    </ul>
  )
}

const Thumb = memo(function Thumb({
  id,
  scrap,
  grid,
  picked,
  onOpen,
}: {
  id: string
  scrap: Scrap
  grid: RefObject<HTMLUListElement | null>
  picked: boolean // 書庫のツリー・書庫の検索で、このスクラップの行を選んでいる（印を付け、見える所まで送る）
  onOpen: (record: string) => void
}) {
  const cell = useRef<HTMLLIElement>(null)
  const near = useCameNear(cell, grid, NEAR_PX)
  const label = usePageLabel(scrap.page)
  const size = scrapSize(scrap)
  const fit = Math.min(THUMB_W / size.w, THUMB_H / size.h)
  useEffect(() => {
    if (picked) cell.current?.scrollIntoView({ block: "nearest" })
  }, [picked])
  return (
    <li ref={cell} className={styles.cell}>
      <button
        type="button"
        className={styles.pick}
        title={label}
        data-scrap-thumb={id}
        aria-pressed={picked}
        onClick={() => onOpen(id)}
      >
        <span className={styles.thumb} style={{ width: THUMB_W, height: THUMB_H }}>
          <span className={styles.fitted} style={{ width: size.w * fit, height: size.h * fit }}>
            {near && (
              <span className={styles.scaled} style={{ transform: `scale(${fit})` }}>
                <ScrapView scrap={scrap} zoom={fit} />
              </span>
            )}
          </span>
        </span>
        <OneLineText className={styles.label} text={label} />
      </button>
    </li>
  )
})
