// コントロールセンターのプロジェクトの画面に置くタスクボード: 出しているプロジェクトのタスクボードを縦に並べる（1 枚ずつ、題の帯・歯車〈プロジェクト設定。直せないプロジェクトには出さない〉・最大化のボタンと中身）。
// 中身は、はじめはストーリーの地図。題の帯の中ほどの切り替えのバッジで、ストーリーの地図とプロジェクトボード（全部のチケット）を替え、
// ストーリーの地図からはストーリーのボード（そのストーリーのチケットだけ）にも入る。替えるときは中身を上下に滑らせる（BoardSlide）。
// どちらのボードも、プロジェクトのレーンに並べる（どれを見せているかは画面の場所に入り、読み直しても残る）。
// タスクボードの出入りは useBoardPhases の様子（phase）で動かす。タスクボードかレーンを最大化すると、ほかのタスクボードは畳み、枠にも最大化を知らせる（左と下を退かせる）

import { useEffect, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { useAllowedOn, useMessages, usePluginState, useRecords, useUpdatePluginState } from "../../../plugin-api/ui"
import { GearIcon, IconButton, TitledArea, useControlCenterMaximize } from "../../base/ui"
import { WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import { PROJECT_UPDATE } from "../project/actions"
import { useOpenProjectSettings } from "../project-settings/useOpenProjectSettings"
import { STORY } from "../story"
import {
  type ShownBoard,
  shownBoardOf,
  storiesOf,
  storyChoiceLabel,
  ticketsOfBoard,
  withShownBoard,
} from "../story/shown"
import { StoryMap } from "../story/ui"
import { TICKET } from "../ticket"
import { TICKET_FILTER } from "../wide-search"
import { FilterIndicator } from "../wide-search/FilterIndicator"
import { filterTickets, isFiltering } from "../wide-search/filter"
import { MAXIMIZED, SHOWN_BOARD } from "."
import { BoardLanes } from "./BoardLanes"
import { BoardSlide } from "./BoardSlide"
import { BoardSwitch } from "./BoardSwitch"
import { CardVisitView } from "./CardVisitView"
import { maximizedAmong, maximizedBoard, released, toggleBoard, toggleLane, withoutGoneLane } from "./maximize"
import { lanesOf, orderedProjects, shownProjects, ticketsByLane } from "./shown"
import styles from "./TaskboardView.module.css"
import { useBoardPhases } from "./useBoardPhases"
import { useBoardSettings } from "./useBoardSettings"

export function TaskboardView() {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const allTickets = useRecords(TICKET.id, { where: [] })
  const stories = useRecords(STORY.id, { where: [] })
  const shownBoards = usePluginState(kit, SHOWN_BOARD)
  const updateShownBoards = useUpdatePluginState(kit, SHOWN_BOARD)
  const filter = usePluginState(kit, TICKET_FILTER)
  const tickets = filterTickets(allTickets, filter, stories)
  const workrooms = useRecords(WORKROOM_SUBJECT, { where: [] })
  const settings = useBoardSettings()
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const ordered = orderedProjects(projects, settings.order)
  const shownIds = shownProjects(ordered, settings.shown).map(p => p.id)
  const maximizedNow = usePluginState(kit, MAXIMIZED)
  const updateMaximized = useUpdatePluginState(kit, MAXIMIZED)
  const phases = useBoardPhases(shownIds, id => updateMaximized(now => released(now, id)))
  const maximized = maximizedAmong(maximizedNow, shownIds)
  useControlCenterMaximize(maximized !== NO_STATE)
  const rendered = ordered.filter(p => p.id in phases)
  const openSettings = useOpenProjectSettings()
  // ボード board（プロジェクトボードかストーリーのボード）のレーンごとのチケットと、出すレーン（絞りの間は、絞りに合うチケットのある未分類も出す）
  const lanesOfBoard = (project: Project, board: ShownBoard) => {
    const byLane = ticketsByLane(ticketsOfBoard(tickets, board), project)
    return { byLane, lanes: lanesOf(project, isFiltering(filter) ? byLane : undefined) }
  }
  // 最大化しているレーンが、見せているボードに出なくなったら（絞りを外して未分類が消えたなど）、レーンの最大化を解く
  const maxProject = maximized === NO_STATE ? undefined : rendered.find(p => p.id === maximized.board)
  const maxShown = maxProject && shownBoardOf(shownBoards[maxProject.id], storiesOf(stories, maxProject.id))
  const maxLanes =
    maxProject && maxShown && maxShown.kind !== "map" ? lanesOfBoard(maxProject, maxShown).lanes.map(l => l.id) : []
  // biome-ignore lint/correctness/useExhaustiveDependencies: 出ているレーンが変わったときだけ見る
  useEffect(() => {
    if (maxProject && maxLanes.length > 0) updateMaximized(now => withoutGoneLane(now, maxProject.id, maxLanes))
  }, [maxProject?.id, maxLanes.join("|")])

  if (ordered.length === 0) return <p className={styles.empty}>{t("No projects")}</p>
  return (
    <div ref={setRoot} className={styles.root}>
      {rendered.map(project => {
        const phase = phases[project.id] ?? "idle"
        const hidden = maximized !== NO_STATE && maximized.board !== project.id
        const projectStories = storiesOf(stories, project.id)
        const shown = shownBoardOf(shownBoards[project.id], projectStories)
        const show = (board: ShownBoard) => updateShownBoards(now => withShownBoard(now, project.id, board))
        const shownStory = shown.kind === "story" ? projectStories.find(s => s.id === shown.story) : undefined
        const laneMax = maximized !== NO_STATE && maximized.board === project.id ? maximized.lane : undefined
        return (
          <div
            key={project.id}
            className={styles.slot}
            data-state={hidden && phase === "idle" ? "hidden" : phase}
            data-board={project.id}
          >
            <TitledArea
              className={styles.board}
              title={project.name}
              actions={
                <>
                  <SettingsGear project={project.id} onOpen={() => openSettings(project.id)} />
                  <FilterIndicator />
                </>
              }
              center={
                <BoardSwitch
                  shown={shown}
                  storyName={shownStory ? storyChoiceLabel(project.storyPrefix, shownStory) : ""}
                  onShow={show}
                />
              }
              maximized={maximizedBoard(maximized) === project.id} // レーンの最大化の間も、タスクボードは最大化している（押すと全部を元に戻す）
              onToggleMaximize={() => updateMaximized(now => toggleBoard(now, project.id))}
            >
              <BoardSlide
                shown={shown}
                render={board =>
                  board.kind === "map" ? (
                    <StoryMap
                      project={project}
                      stories={projectStories}
                      tickets={allTickets.filter(x => x.project === project.id)}
                      onShowStory={story => show({ kind: "story", story })}
                    />
                  ) : (
                    <BoardLanes
                      project={project}
                      {...lanesOfBoard(project, board)}
                      workrooms={workrooms}
                      stories={projectStories}
                      laneMax={laneMax}
                      onToggleMaximize={lane => updateMaximized(now => toggleLane(now, project.id, lane))}
                    />
                  )
                }
              />
            </TitledArea>
          </div>
        )
      })}
      <CardVisitView root={root} />
    </div>
  )
}

// プロジェクト設定を開く歯車（プロジェクトを直せないとき〈閉じたプロジェクトなど〉は出さない）
function SettingsGear({ project, onOpen }: { project: string; onOpen: () => void }) {
  const t = useMessages(kit)
  const allowed = useAllowedOn(PROJECT_UPDATE.id, {}, { record: project }).ok
  if (!allowed) return null
  return (
    <IconButton small label={t("Project settings")} onClick={onOpen}>
      <GearIcon />
    </IconButton>
  )
}
