// コントロールセンターのプロジェクトの画面に置くタスクボード: 出しているプロジェクトのタスクボードを縦に並べる（1 枚ずつ、題の帯・ストーリーの選び・歯車〈プロジェクト設定。直せないプロジェクトには出さない〉・最大化のボタン・レーンの横並び）。
// ストーリーを選ぶと、そのストーリーのチケットだけを、プロジェクトのレーンに並べる（選びは窓の中だけ。プロジェクト全体に戻せる）。
// タスクボードの出入りは useBoardPhases の様子（phase）で動かす。タスクボードかレーンを最大化すると、ほかのタスクボードは畳み、枠にも最大化を知らせる（左と下を退かせる）

import { useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { useAllowedOn, useMessages, usePluginState, useRecords, useUpdatePluginState } from "../../../plugin-api/ui"
import { GearIcon, IconButton, TitledArea, useControlCenterMaximize } from "../../base/ui"
import { WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_UPDATE } from "../project/actions"
import { useOpenProjectSettings } from "../project-settings/useOpenProjectSettings"
import { STORY } from "../story"
import { storiesOf, ticketsOfStory, WHOLE_PROJECT } from "../story/shown"
import { StoryChooser } from "../story/ui"
import { TICKET } from "../ticket"
import { TICKET_FILTER } from "../wide-search"
import { FilterIndicator } from "../wide-search/FilterIndicator"
import { filterTickets } from "../wide-search/filter"
import { BOARD_STORIES, MAXIMIZED } from "."
import { BoardLanes } from "./BoardLanes"
import { CardVisitView } from "./CardVisitView"
import { maximizedAmong, maximizedBoard, released, toggleBoard, toggleLane } from "./maximize"
import { orderedProjects, shownProjects, ticketsByLane } from "./shown"
import styles from "./TaskboardView.module.css"
import { useBoardPhases } from "./useBoardPhases"
import { useBoardSettings } from "./useBoardSettings"

export function TaskboardView() {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const allTickets = useRecords(TICKET.id, { where: [] })
  const stories = useRecords(STORY.id, { where: [] })
  const boardStories = usePluginState(kit, BOARD_STORIES)
  const updateBoardStories = useUpdatePluginState(kit, BOARD_STORIES)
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

  if (ordered.length === 0) return <p className={styles.empty}>{t("No projects")}</p>
  return (
    <div ref={setRoot} className={styles.root}>
      {rendered.map(project => {
        const phase = phases[project.id] ?? "idle"
        const hidden = maximized !== NO_STATE && maximized.board !== project.id
        const projectStories = storiesOf(stories, project.id)
        const chosen = (boardStories !== NO_STATE && boardStories[project.id]) || WHOLE_PROJECT
        const byLane = ticketsByLane(ticketsOfStory(tickets, chosen, projectStories), project)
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
                  <StoryChooser
                    project={project}
                    stories={projectStories}
                    chosen={chosen}
                    onChoose={story =>
                      updateBoardStories(now => ({ ...(now === NO_STATE ? {} : now), [project.id]: story }))
                    }
                  />
                  <SettingsGear project={project.id} onOpen={() => openSettings(project.id)} />
                  <FilterIndicator />
                </>
              }
              maximized={maximizedBoard(maximized) === project.id} // レーンの最大化の間も、タスクボードは最大化している（押すと全部を元に戻す）
              onToggleMaximize={() => updateMaximized(now => toggleBoard(now, project.id))}
            >
              <BoardLanes
                project={project}
                byLane={byLane}
                workrooms={workrooms}
                stories={projectStories}
                laneMax={laneMax}
                onToggleMaximize={lane => updateMaximized(now => toggleLane(now, project.id, lane))}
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
