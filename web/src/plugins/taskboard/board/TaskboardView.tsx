// コントロールセンターのプロジェクトの画面に置くタスクボード: 出しているプロジェクトのタスクボードを縦に並べる（1 枚ずつ、題の帯・歯車〈プロジェクト設定。直せないプロジェクトには出さない〉・最大化のボタンと中身）。
// 中身は、はじめはプロジェクトボード。題の帯の中ほどの切り替えのバッジで、ストーリーの地図とプロジェクトボード（全部のチケット）を替え、
// ストーリーの地図からはストーリーのボード（そのストーリーのチケットだけ）やワークフローにも入る。替えるときは中身を上下に滑らせる（BoardSlide）。
// どちらのボードも、プロジェクトのレーンに並べる（どれを見せているかは画面の場所に入り、読み直しても残る）。
// タスクボードの出入りは useBoardPhases の様子（phase）で動かす。タスクボードかレーンを最大化すると、ほかのタスクボードは畳み、枠にも最大化を知らせる（左と下を退かせる）。
// 出すプロジェクトが無いときは、その文と、プロジェクトを作るボタン

import { type ComponentProps, type Ref, useEffect, useMemo, useRef, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import {
  Slot,
  useAllowedOn,
  useMessages,
  usePluginState,
  useRecords,
  useResetPluginState,
  useUpdatePluginState,
} from "../../../plugin-api/ui"
import {
  GearIcon,
  IconButton,
  joinRefs,
  OneLineText,
  TitledArea,
  useAnchorsScroll,
  useControlCenterMaximize,
  useScreenRegionRef,
} from "../../base/ui"
import { WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_UPDATE } from "../project/actions"
import { ProjectCreateButton } from "../project-create/ui"
import { useOpenProjectSettings } from "../project-settings/useOpenProjectSettings"
import { STORY } from "../story"
import { type ShownBoard, shownBoardOf, storiesOf, storyChoiceLabel, withShownBoard } from "../story/shown"
import { StoryMap } from "../story/ui"
import { TICKET } from "../ticket"
import { useTourSettings } from "../tour/settings-refs"
import { useTaskboardTourRefs } from "../tour/tour-refs"
import { FilterIndicator } from "../wide-search/FilterIndicator"
import { filterTickets } from "../wide-search/filter"
import { useTicketFilter } from "../wide-search/useTicketFilter"
import { MAXIMIZED, REVEAL_PROJECT, SHOWN_BOARD } from "."
import { AddTicketButton } from "./AddTicketButton"
import { BoardLanes } from "./BoardLanes"
import { BoardSlide } from "./BoardSlide"
import { BoardSwitch } from "./BoardSwitch"
import { CardVisitView } from "./CardVisitView"
import { maximizedAmong, maximizedBoard, released, toggleBoard, toggleLane, withoutGoneLane } from "./maximize"
import { lanesOfMaxBoard, laneViewOf, orderedProjects, shownProjects } from "./shown"
import { WORKFLOW_VIEW } from "./slots"
import styles from "./TaskboardView.module.css"
import { useBoardPhases } from "./useBoardPhases"
import { useBoardSettings } from "./useBoardSettings"
import { useMaximizeMotion } from "./useMaximizeMotion"

export function TaskboardView() {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const allTickets = useRecords(TICKET.id, { where: [] })
  const stories = useRecords(STORY.id, { where: [] })
  const guards = useRef(new Map<string, (go: () => void) => void>())
  const [savingIds, setSavingIds] = useState<readonly string[]>([]) // ワークフローの保存の答えを待っているプロジェクト
  const shownBoards = usePluginState(kit, SHOWN_BOARD)
  const updateShownBoards = useUpdatePluginState(kit, SHOWN_BOARD)
  const filter = useTicketFilter()
  const tickets = filterTickets(allTickets, filter, stories, projects)
  const workrooms = useRecords(WORKROOM_SUBJECT, { where: [] })
  const settings = useBoardSettings()
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const ordered = orderedProjects(projects, settings.order)
  const shownIds = shownProjects(ordered, settings.shown).map(p => p.id)
  const maximizedNow = usePluginState(kit, MAXIMIZED)
  const updateMaximized = useUpdatePluginState(kit, MAXIMIZED)
  const phases = useBoardPhases(shownIds, id => updateMaximized(now => released(now, id)))
  const reveal = usePluginState(kit, REVEAL_PROJECT)
  const done = useResetPluginState(kit, REVEAL_PROJECT)
  // 作成直後は、プロジェクトの選択が既定（先頭だけ）で新しい枠がまだ出ていないことがある。
  useEffect(() => {
    if (reveal === NO_STATE || !root) return
    if (!shownIds.includes(reveal)) {
      if (!settings.canChange || !ordered.some(p => p.id === reveal)) done()
      else settings.setShown([...shownIds, reveal])
      return
    }
    if (phases[reveal] !== "idle") return
    const slot = Array.from(root.children).find(el => el.getAttribute("data-board") === reveal)
    if (!slot) return
    // 枠が開き終わるまで待って、ほかのプロジェクトの中身は動かさない。
    let cancelled = false
    void Promise.allSettled(slot.getAnimations().map(animation => animation.finished)).then(() => {
      if (cancelled) return
      slot.scrollIntoView({ block: "nearest" })
      done()
    })
    return () => {
      cancelled = true
    }
  }, [reveal, root, shownIds, ordered, settings, phases, done])
  const maximized = maximizedAmong(maximizedNow, shownIds)
  useControlCenterMaximize(maximized !== NO_STATE)
  const rendered = ordered.filter(p => p.id in phases)
  const motion = useMaximizeMotion(maximized, rendered.length > 1)
  const openSettings = useOpenProjectSettings()
  const tour = useTaskboardTourRefs(shownIds[0], storiesOf(stories, shownIds[0] ?? ""))
  const whole = tour.whole
  const tourSettings = useTourSettings(openSettings)
  const scroll = useAnchorsScroll(kit.name("taskboards")) // カードの伝言や印を、画面の縦のスクロールで見えている所だけに出す
  const tourRoot = useMemo(
    () => joinRefs<HTMLDivElement | null>(setRoot, whole, tourSettings, scroll),
    [whole, tourSettings, scroll],
  )
  // 最大化しているレーンが、見せているボードに出なくなったら（絞りを外して未分類が消えた・設定でレーンを消したなど）、レーンの最大化を解く
  const maxBoardLanes = lanesOfMaxBoard(maximized, rendered, shownBoards, stories, tickets, filter)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 出ているレーンが変わったときだけ見る
  useEffect(() => {
    if (maximized !== NO_STATE && maxBoardLanes)
      updateMaximized(now => withoutGoneLane(now, maximized.board, maxBoardLanes))
  }, [maximizedBoard(maximized), maxBoardLanes?.join("|")])

  if (ordered.length === 0)
    return (
      <div ref={tour.whole} className={styles.empty}>
        <p className={styles.emptyNote}>{t("No projects")}</p>
        <ProjectCreateButton look="empty" />
      </div>
    )
  return (
    <div ref={tourRoot} className={styles.root}>
      {rendered.map(project => {
        const phase = phases[project.id] ?? "idle"
        const hidden = maximized !== NO_STATE && maximized.board !== project.id
        const projectStories = storiesOf(stories, project.id)
        const shown = shownBoardOf(shownBoards[project.id], projectStories)
        const show = (board: ShownBoard) => updateShownBoards(now => withShownBoard(now, project.id, board))
        const shownStory = shown.kind === "story" ? projectStories.find(s => s.id === shown.story) : undefined
        const first = project.id === shownIds[0]
        const laneMax = maximized !== NO_STATE && maximized.board === project.id ? maximized.lane : undefined
        return (
          <BoardSlot
            key={project.id}
            project={project.id}
            landmark={first ? tour.slot : undefined}
            data-state={hidden && phase === "idle" ? "hidden" : phase}
          >
            <TitledArea
              className={styles.board}
              title={<OneLineText text={project.name} title={project.name} />}
              actions={
                <>
                  <SettingsGear
                    ref={first ? tour.settings : undefined}
                    project={project.id}
                    onOpen={() => openSettings(project.id)}
                  />
                  <AddTicketButton ref={first ? tour.addTicket : undefined} project={project} />
                  <FilterIndicator />
                </>
              }
              center={
                <BoardSwitch
                  ref={first ? tour.switch : undefined}
                  mapRef={first ? tour.mapSwitch : undefined}
                  shown={shown}
                  storyName={shownStory ? storyChoiceLabel(project.storyPrefix, shownStory) : ""}
                  disabled={shown.kind === "workflow" && savingIds.includes(project.id)}
                  onShow={next => {
                    const leave = shown.kind === "workflow" && guards.current.get(project.id)
                    if (leave) leave(() => show(next))
                    else show(next)
                  }}
                />
              }
              maximized={maximizedBoard(maximized) === project.id} // レーンの最大化の間も、タスクボードは最大化している（押すと全部を元に戻す）
              onToggleMaximize={() => updateMaximized(now => toggleBoard(now, project.id))}
            >
              <BoardSlide
                shown={shown}
                // ランドマークは今の中身にだけ付ける（滑らせる間の前の中身には付けない）
                render={board =>
                  board.kind === "workflow" ? (
                    <Slot
                      name={WORKFLOW_VIEW}
                      props={{
                        project: project.id,
                        registerLeave: leave => {
                          const map = guards.current
                          map.set(project.id, leave)
                          return () => {
                            if (map.get(project.id) === leave) map.delete(project.id)
                          }
                        },
                        onSaving: saving =>
                          setSavingIds(now => {
                            const others = now.filter(id => id !== project.id)
                            return saving ? [...others, project.id] : others
                          }),
                      }}
                    />
                  ) : board.kind === "map" ? (
                    <StoryMap
                      ref={first && board === shown ? tour.map : undefined}
                      project={project}
                      stories={projectStories}
                      tickets={allTickets.filter(x => x.project === project.id)}
                      onShowStory={story => show({ kind: "story", story })}
                    />
                  ) : (
                    <BoardLanes
                      ref={first && board === shown ? tour.lanes : undefined}
                      project={project}
                      board={board}
                      top={first}
                      {...laneViewOf(project, board, tickets, filter)}
                      workrooms={workrooms}
                      stories={projectStories}
                      laneMax={laneMax}
                      motion={motion}
                      onToggleMaximize={lane => updateMaximized(now => toggleLane(now, project.id, lane))}
                    />
                  )
                }
              />
            </TitledArea>
          </BoardSlot>
        )
      })}
      <CardVisitView root={root} />
    </div>
  )
}

// タスクボード 1 枚の枠: プロジェクトごとの画面区画を名乗る（並べたタスクボードの中の区画を、同じ名前でも見分けるため）
function BoardSlot({
  project,
  landmark,
  ...rest
}: {
  project: string
  landmark: ((el: HTMLDivElement | null) => () => void) | undefined // 使い方のツアーのランドマーク（最初に出ているタスクボードの物だけ）
} & Omit<ComponentProps<"div">, "ref" | "className">) {
  const region = useScreenRegionRef(kit.name(`taskboard-${project}`))
  const ref = useMemo(() => joinRefs<HTMLDivElement>(region, ...(landmark ? [landmark] : [])), [region, landmark])
  return <div {...rest} ref={ref} className={styles.slot} data-board={project} />
}

// プロジェクト設定を開く歯車（プロジェクトを直せないとき〈閉じたプロジェクトなど〉は出さない）
function SettingsGear({
  project,
  onOpen,
  ref,
}: {
  project: string
  onOpen: () => void
  ref?: Ref<HTMLButtonElement> | undefined // 使い方のツアーのランドマーク（ツアー用のプロジェクトの物だけ）
}) {
  const t = useMessages(kit)
  const allowed = useAllowedOn(PROJECT_UPDATE.id, {}, { record: project }).ok
  if (!allowed) return null
  return (
    <IconButton ref={ref} small label={t("Project settings")} onClick={onOpen}>
      <GearIcon />
    </IconButton>
  )
}
