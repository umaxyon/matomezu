// 題の帯の中ほどの、見せる物の切り替えのバッジ: 左の区画はプロジェクトボード（ストーリーのボードを見ている間は、そのストーリーの名前）、右の区画はストーリーの地図。
// 今見ている物は文字で、移れる先はリンクで出す（ストーリーのボードからプロジェクトボードへは、ストーリーの地図を通る）
import { useMessages } from "../../../plugin-api/ui"
import { OneLineText } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT_BOARD_SHOWN, type ShownBoard, STORY_MAP_SHOWN } from "../story/shown"
import styles from "./BoardSwitch.module.css"

export function BoardSwitch({
  shown,
  storyName,
  onShow,
}: {
  shown: ShownBoard
  storyName: string // ストーリーのボードを見ている間の、左の区画の名前
  onShow: (board: ShownBoard) => void
}) {
  const t = useMessages(kit)
  return (
    <span className={styles.switch} data-board-switch>
      {shown.kind === "story" ? (
        <Current text={storyName} />
      ) : (
        <Part text={t("Project board")} current={shown.kind === "project"} onShow={() => onShow(PROJECT_BOARD_SHOWN)} />
      )}
      <span className={styles.divider} aria-hidden="true">
        |
      </span>
      <Part text={t("Story map (switch)")} current={shown.kind === "map"} onShow={() => onShow(STORY_MAP_SHOWN)} />
    </span>
  )
}

// 今見ている物: ストーリーの名前（データから来る文字）
const Current = ({ text }: { text: string }) => (
  <OneLineText className={styles.current} aria-current="true" data-board-name text={text} />
)

// プロジェクトボード・ストーリーの地図の区画（画面の文言）: 今見ている物なら文字、ほかはリンク
function Part({ text, current, onShow }: { text: string; current: boolean; onShow: () => void }) {
  if (current)
    return (
      <span className={styles.current} aria-current="true" data-board-name>
        {text}
      </span>
    )
  return (
    <button type="button" className={styles.link} onClick={onShow}>
      {text}
    </button>
  )
}
