// ストーリーの進捗の絵: 右の枠の円グラフ（レーンごとの枚数の扇と、レーンの名前と枚数の行。枠が狭ければ行は円の下。上の小見出しの右に完了の数）と、地図のストーリーカードの下の縁の細い棒。
// 扇と棒はレーンの並びの順に、12 時から右回り・左から右へ。色は役で決める（作業中の印のレーン・完了のレーン・ほか）
import type { Ref } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { OneLineText } from "../../base/ui"
import { kit } from "../kit"
import { SectionHead } from "../SectionHead"
import styles from "./StoryMap.module.css"
import { type LaneCount, pieSlicesOf, progressOf } from "./shown"

const R = 60 // 円グラフの半径

// 右の枠の進捗。チケットが無ければ空の円だけ
export function StoryProgress({
  counts,
  doneLane,
  ref,
}: {
  counts: readonly LaneCount[]
  doneLane: string | undefined
  ref?: Ref<HTMLDivElement> | undefined // 使い方のツアーのランドマーク（ツアー用のプロジェクトの物だけ）
}) {
  const t = useMessages(kit)
  const p = progressOf(counts, doneLane)
  return (
    <div ref={ref} className={styles.progress} data-story-progress>
      <SectionHead
        aside={
          <span className={styles.progressCount}>
            {p.done === undefined
              ? t("Tickets {all}", { all: p.all })
              : t("Done {done} / {all}", { done: p.done, all: p.all })}
          </span>
        }
      >
        {t("Progress")}
      </SectionHead>
      <div className={styles.progressBody}>
        <svg className={styles.pie} width={2 * R} height={2 * R} viewBox={`0 0 ${2 * R} ${2 * R}`} aria-hidden="true">
          {p.all === 0 ? (
            <circle className={styles.pieEmpty} cx={R} cy={R} r={R - 0.5} />
          ) : (
            pieSlicesOf(counts, R).map(c => (
              <path key={c.key} className={styles.slice} d={c.d} data-role={c.role} data-alt={c.alt} />
            ))
          )}
        </svg>
        {counts.length > 0 ? (
          <ul className={styles.legend}>
            {counts.map(c => (
              <li key={c.key} data-lane-count={c.key}>
                <span className={styles.swatch} data-role={c.role} data-alt={c.alt} />
                {c.name === undefined ? (
                  <span className={styles.legendName}>{t("Unsorted")}</span>
                ) : (
                  <OneLineText className={styles.legendName} text={c.name} />
                )}
                <span>{c.count}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  )
}

// 地図のストーリーカードの下の縁の細い棒（レーンごとの枚数の幅）
export function StoryProgressBar({ counts }: { counts: readonly LaneCount[] }) {
  return (
    <span className={styles.cardBar} aria-hidden="true">
      {counts.map(c => (
        <span key={c.key} data-role={c.role} data-alt={c.alt} style={{ flexGrow: c.count }} />
      ))}
    </span>
  )
}
