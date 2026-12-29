// タスクボード 1 枚のレーンの横並び。レーンのタイトル帯をドラッグすると、レーンを左右に入れ替える（プロジェクトのレーンの並びを書き換える。直せないプロジェクトと、レーンを最大化している間は動かせない）
import { useMemo } from "react"
import { Slot, useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { EmojiText, joinRefs, useAnchorsScroll, useGripDrag } from "../../base/ui"
import { kit } from "../kit"
import type { Project } from "../project"
import { PROJECT_UPDATE } from "../project/actions"
import type { Story } from "../story"
import type { ShownBoard } from "../story/shown"
import type { Ticket } from "../ticket"
import { useTourProject } from "../tour/useTourProject"
import { LaneView } from "./LaneView"
import { laneKeyOf, movedLanes } from "./lane-order"
import { shownLaneMax } from "./maximize"
import type { MaximizeMotion } from "./maximize-motion"
import type { LaneInfo, WorkroomRecord } from "./shown"
import { PLUGIN_FRAMES } from "./slots"
import styles from "./TaskboardView.module.css"

export function BoardLanes({
  project,
  board,
  top,
  lanes,
  byLane,
  workrooms,
  stories,
  laneMax,
  motion,
  onToggleMaximize,
  ref,
}: {
  project: Project
  board: ShownBoard // 見せているボード（ストーリーのボードは、並ぶカードが違うので画面区画の名前を分ける）
  top: boolean // プロジェクトの画面の一番上のボード（ほかのプラグインの枠に渡す）
  lanes: readonly LaneInfo[] // 出すレーン（shown.ts の lanesOf）
  byLane: Readonly<Record<string, Ticket[]>>
  workrooms: readonly WorkroomRecord[]
  stories: readonly Story[] // プロジェクトのストーリー（チケットの番号の頭に付ける）
  laneMax: string | undefined // 最大化しているレーンの id
  motion: MaximizeMotion // 最大化・元に戻すの動き
  onToggleMaximize: (lane: string) => void
  ref?: ((el: HTMLDivElement | null) => void) | undefined // 使い方のツアーのランドマーク（最初に出ているタスクボードの物だけ）
}) {
  const t = useMessages(kit)
  const scroll = useAnchorsScroll(kit.name(board.kind === "story" ? `board-lanes-${board.story}` : "board-lanes")) // レーンの中の伝言や印を、横のスクロールで見えている所だけに出す
  const box = useMemo(() => joinRefs<HTMLDivElement>(scroll, ...(ref ? [ref] : [])), [scroll, ref])
  const actions = useActions()
  const maxLane = shownLaneMax(
    laneMax,
    lanes.map(l => l.id),
  ) // 出ていないレーンの最大化は無いものとする（TaskboardView が解くまでの間）
  const canMove = useAllowedOn(PROJECT_UPDATE.id, {}, { record: project.id }).ok && maxLane === undefined
  const { dragRowProps, gripProps, ghost, markClass } = useGripDrag(
    (dragging, over) => {
      actions.perform(PROJECT_UPDATE.id, { lanes: movedLanes(project.lanes, dragging, over) }, { record: project.id })
    },
    project.lanes.map(laneKeyOf),
    id => {
      const name = lanes.find(lane => lane.id === id)?.name ?? null
      return name === null ? t("Unsorted") : <EmojiText text={name} />
    },
    "x",
  )
  const tourProject = useTourProject()
  return (
    <div ref={box} className={styles.lanes} data-lane-max={maxLane !== undefined}>
      {lanes.map((lane, i) => (
        <LaneView
          key={lane.id}
          project={project}
          top={top}
          tour={ref !== undefined && project.id === tourProject && i === 0}
          lane={lane}
          tickets={byLane[lane.id] ?? []}
          workrooms={workrooms}
          stories={stories}
          maximized={maxLane === lane.id}
          folded={maxLane !== undefined && maxLane !== lane.id}
          motion={motion}
          onToggleMaximize={() => onToggleMaximize(lane.id)}
          drag={canMove ? { rowProps: dragRowProps(lane.id), gripProps: gripProps(lane.id), markClass } : undefined}
        />
      ))}
      <Slot name={PLUGIN_FRAMES} props={{ project: project.id, top }} />
      {ghost}
    </div>
  )
}
