// ストーリーの地図の下の帯: ストーリーを足す（未登録のストーリーカードを置く）・ほかのプラグインのスロット・倍率（［−］100%［＋］）・全体を見せる
import { Slot, useMessages } from "../../../plugin-api/ui"
import { BarButton, IconButton } from "../../base/ui"
import { STORY_MAP_FOOTER } from "../board/slots"
import { FitIcon, MinusIcon, PlusIcon } from "../icons"
import { kit } from "../kit"
import { ZOOM_MAX, ZOOM_MIN } from "./map-geometry"
import styles from "./StoryMap.module.css"

export function StoryMapFooter({
  project,
  add,
  zoom,
  onZoom,
  onFit,
}: {
  project: string
  add: { shown: boolean; enabled: boolean; run: () => void } // ［＋ ストーリー］（ビジターの窓では出さない）
  zoom: number
  onZoom: (steps: number) => void
  onFit: (() => void) | undefined // 全体を見せる（ストーリーが無ければ押せない）
}) {
  const t = useMessages(kit)
  const pct = Math.round(zoom * 100)
  return (
    <div className={styles.footer}>
      {add.shown ? (
        <BarButton disabled={!add.enabled} onClick={add.run}>
          <PlusIcon />
          {t("Story")}
        </BarButton>
      ) : null}
      <Slot name={STORY_MAP_FOOTER} props={{ project }} />
      <span className={styles.spacer} />
      <IconButton small label={t("Zoom out")} disabled={zoom <= ZOOM_MIN} onClick={() => onZoom(-1)}>
        <MinusIcon />
      </IconButton>
      <span className={styles.zoom} aria-live="polite">
        {pct}%
      </span>
      <IconButton small label={t("Zoom in")} disabled={zoom >= ZOOM_MAX} onClick={() => onZoom(1)}>
        <PlusIcon />
      </IconButton>
      <IconButton small label={t("Show the whole map")} disabled={!onFit} onClick={onFit}>
        <FitIcon />
      </IconButton>
    </div>
  )
}
