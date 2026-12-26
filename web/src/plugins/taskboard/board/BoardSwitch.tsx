// 題の帯の中ほどの、見せる物の切り替えのバッジ: 左からプロジェクトボード・見ているストーリーの名前かワークフロー・ストーリーの地図。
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
  disabled,
  onShow,
  ref,
  mapRef,
}: {
  shown: ShownBoard
  storyName: string // ストーリーのボードを見ている間の、真ん中のバッジの名前
  disabled: boolean // ほかのボードへ移れない間（ワークフローの保存の答えを待つ間）
  onShow: (board: ShownBoard) => void
  ref?: Ref<HTMLSpanElement> | undefined // 使い方のツアーのランドマーク（最初に出ているタスクボードの物だけ）
  mapRef?: ((el: HTMLElement | null) => void) | undefined // ストーリーの地図の区画の、使い方のツアーのランドマーク（ツアー用のプロジェクトの物だけ）
}) {
  const t = useMessages(kit)
  return (
    <span ref={ref} className={styles.switch} data-board-switch>
      <Part
        text={t("Project board")}
        current={shown.kind === "project"}
        disabled={disabled}
        onShow={() => onShow(PROJECT_BOARD_SHOWN)}
      />
      {shown.kind === "workflow" && <Current text={t("Workflow")} />}
      {shown.kind === "story" ? <Current text={storyName} /> : null}
      <Part
        ref={mapRef}
        text={t("Story map (switch)")}
        current={shown.kind === "map"}
        disabled={disabled}
        onShow={() => onShow(STORY_MAP_SHOWN)}
      />
    </span>
  )
}

// 今見ている物: ストーリーの名前かワークフロー
const Current = ({ text }: { text: string }) => (
  <OneLineText className={styles.badge} aria-current="true" data-board-name data-story-name text={text} title={text} />
)

// プロジェクトボード・ストーリーの地図の区画（画面の文言）: 今見ている物なら目立たせ、ほかは押せるバッジ
function Part({
  text,
  current,
  disabled,
  onShow,
  ref,
}: {
  text: string
  current: boolean
  disabled: boolean
  onShow: () => void
  ref?: ((el: HTMLElement | null) => void) | undefined
}) {
  if (current)
    return (
      <span ref={ref} className={styles.badge} aria-current="true" data-board-name>
        {text}
      </span>
    )
  return (
    <button ref={ref} type="button" className={styles.badge} disabled={disabled} onClick={onShow}>
      {text}
    </button>
  )
}
