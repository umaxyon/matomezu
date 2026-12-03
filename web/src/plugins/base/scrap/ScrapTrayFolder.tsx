// スクラップトレイ（書庫のシステムフォルダ）を書庫の画面で開いたときに、中身の代わりに出す一覧: 利用者が切り抜いたスクラップを、切り抜いた新しい順に、決まった大きさのサムネイルで並べる。
// 押すとスクラップルックのダイアログを開く（look.ts）。上下に並んだブックスクリーンのカレントのステージに置けるなら置く形で、置けなければ見るだけで。
// サムネイルの絵（元のページの中身を丸ごと描く）は、一覧の見える所に近づいてから描く（枠と名前は初めから並べる）

import { type RefObject, useEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useRecords } from "../../../ui/record-hooks"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { useOpenLook } from "./look-screens"
import styles from "./ScrapTrayFolder.module.css"
import { ScrapView } from "./ScrapView"
import { SCRAP, type Scrap, scrapSize } from "./scrap"
import { usePageLabel } from "./use-page-label"

// サムネイルの大きさ（px）
const THUMB_W = 120
const THUMB_H = 90

export function ScrapTrayFolder() {
  const t = useMessages(kit)
  const scraps = useRecords(SCRAP.id, { where: [], order: { key: "cutAt", dir: "desc" } })
  const open = useOpenLook()
  const grid = useRef<HTMLUListElement>(null)
  if (scraps.length === 0) return <p className={styles.empty}>{t("No scraps")}</p>
  return (
    <ul ref={grid} className={styles.grid} aria-label={t("Scrap tray")}>
      {scraps.map(s => (
        <Thumb key={s.id} id={s.id} scrap={{ page: s.page, area: s.area, scale: s.scale }} grid={grid} onOpen={open} />
      ))}
    </ul>
  )
}

function Thumb({
  id,
  scrap,
  grid,
  onOpen,
}: {
  id: string
  scrap: Scrap
  grid: RefObject<HTMLUListElement | null>
  onOpen: (record: string) => void
}) {
  const cell = useRef<HTMLLIElement>(null)
  const near = useNear(cell, grid)
  const label = usePageLabel(scrap.page)
  const size = scrapSize(scrap)
  const fit = Math.min(THUMB_W / size.w, THUMB_H / size.h)
  return (
    <li ref={cell} className={styles.cell}>
      <button type="button" className={styles.pick} title={label} data-scrap-thumb={id} onClick={() => onOpen(id)}>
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
}

// サムネイルのマス el が一覧 grid の見える所（の 1 行先まで）に近づいたか（一度近づいたらそのまま）
function useNear(el: RefObject<HTMLElement | null>, grid: RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const target = el.current
    if (near || target === null) return
    const seen = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && setNear(true), {
      root: grid.current,
      rootMargin: `${THUMB_H}px 0px`,
    })
    seen.observe(target)
    return () => seen.disconnect()
  }, [el, grid, near])
  return near
}
