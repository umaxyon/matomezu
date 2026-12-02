// スクラップトレイ（書庫のシステムフォルダ）を書庫の画面で開いたときに、中身の代わりに出す一覧: 利用者が切り抜いたスクラップを、切り抜いた新しい順に、決まった大きさのサムネイルで並べる。
// 押すとプレビューのダイアログを開く（preview.ts）。上下に並んだブックスクリーンのカレントのステージに置けるなら置く形で、置けなければ見るだけで

import { useMessages } from "../../../ui/i18n"
import { useRecords } from "../../../ui/record-hooks"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import { useOpenPreview } from "./preview-screens"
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
  const label = usePageLabel(scrap.page)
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
