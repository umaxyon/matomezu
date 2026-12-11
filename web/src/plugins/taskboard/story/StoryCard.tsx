// ストーリーの地図のストーリーカード 1 枚: 番号と名前（名前は 2 行で切る）。閉じた物は色を変えて ✓、進行中の物は番号の左に走る人と、下の縁にレーンごとの枚数の細い棒。
// クリックで選び、ダブルクリック（キーなら Enter）でそのストーリーのボード。動かせるなら掴んで動かせ、矢印を引けるなら、選んでいる間は右の縁に矢印を引く点を出す
import type { KeyboardEvent, PointerEvent } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { EmojiText, useAnchorRef, useClickOrDouble } from "../../base/ui"
import { RunnerIcon } from "../icons"
import { kit } from "../kit"
import type { Rect } from "./map-geometry"
import styles from "./StoryMap.module.css"
import { StoryProgressBar } from "./StoryProgress"
import type { LaneCount, StoryState } from "./shown"
import { STORY, type Story } from "./story"

type DragHandlers = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void
  onPointerMove: (e: PointerEvent<HTMLElement>) => void
  onPointerUp: () => void
  onPointerCancel: () => void
  onLostPointerCapture: () => void
}

export function StoryCard({
  label,
  name,
  story,
  state,
  counts,
  selected,
  at,
  dragging,
  moveHandlers,
  linkHandlers,
  onSelect,
  onOpen,
}: {
  label: string // 番号の見せ方（例 S01）
  name: string // 読み上げの名前（番号と名前。閉じていれば ✓）
  story: Story
  state: StoryState
  counts: readonly LaneCount[] | undefined // 下の縁の棒に出すレーンごとの枚数（出さなければ無い）
  selected: boolean
  at: Rect // 面の上の置き場（ドラッグの間は掴んだ所）
  dragging: boolean
  moveHandlers: DragHandlers | undefined // 動かせなければ無い
  linkHandlers: DragHandlers | undefined // 矢印を引けなければ無い
  onSelect: () => void
  onOpen: () => void
}) {
  const t = useMessages(kit)
  const click = useClickOrDouble(onSelect, onOpen)
  const anchor = useAnchorRef()
  // Enter はいつも開く。Space は押す（click を起こすので、選ぶ。鳥の道具の間は鳥の道具のレイヤーが受けてスタンドを出す）
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    if (e.key === "Enter") {
      e.preventDefault()
      onOpen()
    } else if (e.key === " ") {
      e.preventDefault()
      e.currentTarget.click()
    }
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: 中に矢印を引く点（ボタン）を持つので、button にできない
    <div
      ref={anchor(story.id, { subject: STORY.id, id: story.id })}
      role="button"
      tabIndex={0}
      className={styles.card}
      style={{ left: at.x, top: at.y, width: at.w, height: at.h }}
      data-story-card={story.id}
      data-selected={selected}
      data-state={state}
      data-dragging={dragging}
      aria-pressed={selected}
      aria-label={name}
      onClick={click}
      onKeyDown={onKeyDown}
      {...moveHandlers}
    >
      <span className={styles.cardLabel}>
        {state === "closed" ? <span className={styles.check}>✓</span> : null}
        {state === "in-progress" ? <RunnerIcon /> : null}
        {label}
      </span>
      <span className={styles.cardName}>
        <EmojiText text={story.name} />
      </span>
      {counts ? <StoryProgressBar counts={counts} /> : null}
      {selected && linkHandlers ? (
        // biome-ignore lint/a11y/useSemanticElements: ストーリーカード（role が button の div）の中に置くので、button 要素にできない
        <span
          className={styles.linkHandle}
          role="button"
          tabIndex={-1}
          aria-label={t("Draw an arrow")}
          title={t("Draw an arrow")}
          {...linkHandlers}
          onPointerDown={e => {
            e.stopPropagation()
            linkHandlers.onPointerDown(e)
          }}
        />
      ) : null}
    </div>
  )
}
