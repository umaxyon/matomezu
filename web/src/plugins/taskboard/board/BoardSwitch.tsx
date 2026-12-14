// 題の帯の中ほどの、見せる物の切り替えのバッジ: 左からプロジェクトボード・（ストーリーのボードを見ている間だけ）そのストーリーの名前・ストーリーの地図。
// 今見ている物を色で目立たせ、ほかは押すとそれに移る
import type { Ref } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { OneLineText } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT_BOARD_SHOWN, type ShownBoard, STORY_MAP_SHOWN } from "../story/shown"
import styles from "./BoardSwitch.module.css"

export function BoardSwitch({
  shown,
  storyName,
  onShow,
  ref,
}: {
  shown: ShownBoard
  storyName: string // ストーリーのボードを見ている間の、真ん中のバッジの名前
  onShow: (board: ShownBoard) => void
  ref?: Ref<HTMLSpanElement> | undefined // 使い方のツアーのランドマーク（最初に出ているタスクボードの物だけ）
}) {
  const t = useMessages(kit)
  return (
    <span ref={ref} className={styles.switch} data-board-switch>
      <Part text={t("Project board")} current={shown.kind === "project"} onShow={() => onShow(PROJECT_BOARD_SHOWN)} />
      {shown.kind === "story" ? <Current text={storyName} /> : null}
      <Part text={t("Story map (switch)")} current={shown.kind === "map"} onShow={() => onShow(STORY_MAP_SHOWN)} />
    </span>
  )
}

// 今見ている物: ストーリーの名前（データから来る文字）
const Current = ({ text }: { text: string }) => (
  <OneLineText className={styles.badge} aria-current="true" data-board-name text={text} />
)

// プロジェクトボード・ストーリーの地図の区画（画面の文言）: 今見ている物なら目立たせ、ほかは押せるバッジ
function Part({ text, current, onShow }: { text: string; current: boolean; onShow: () => void }) {
  if (current)
    return (
      <span className={styles.badge} aria-current="true" data-board-name>
        {text}
      </span>
    )
  return (
    <button type="button" className={styles.badge} onClick={onShow}>
      {text}
    </button>
  )
}
