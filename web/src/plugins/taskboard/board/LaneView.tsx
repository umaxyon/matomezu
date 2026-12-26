// タスクボードのレーン 1 列: タイトル帯（左端に並べ方のボタン。押すと一覧。真ん中に名前と、プロジェクトの laneShows.count がオンなら「/ 数」。右端に最大化のボタン）と、ほかのプラグインの枠（スロット lane-frames）と、並べ方のとおりに並べたチケットカード。
// 最大化すると、このレーンだけでタスクボードの幅いっぱいに広がり、ほかのレーンは畳まれる。最大化・元に戻すで動いている間はチケットカードを隠し、動き終わってから、折り返す並びにして出す
// （動いている間に折り返すと、高さが変わるたびにチケットカードが別の列へ移り直して、ちらつくため）
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { Slot, useContextMenu, useMessages, usePluginState, useUpdatePluginState } from "../../../plugin-api/ui"
import type { GripProps, useGripDrag } from "../../base/ui"
import { joinRefs, OneLineText, useAnchorRef, useAnchorsScroll } from "../../base/ui"
import { useWorkingOf } from "../current-ticket/useCurrentTickets"
import { MaximizeIcon, RestoreIcon, SortIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT, type Project, UNSORTED } from "../project"
import type { Story } from "../story"
import { TICKET, type Ticket } from "../ticket"
import { assigneesOf } from "../ticket/assignees"
import { ticketLabelWithStory } from "../ticket/story-label"
import { tagsOf } from "../ticket/tags"
import { useOpenTicket } from "../ticket-screen/useOpenTicket"
import { useLaneTourRefs } from "../tour/tour-refs"
import { usePracticeProject } from "../tour/useTourProject"
import { CARD_VISIT, LANE_SORTS, TICKET_CONTEXT } from "."
import { cardObserver } from "./card-observer"
import styles from "./LaneView.module.css"
import { laneInMotion, type MaximizeMotion } from "./maximize-motion"
import { SortTray } from "./SortTray"
import { cardSizeOf, type LaneInfo, type WorkroomRecord } from "./shown"
import { LANE_FRAMES } from "./slots"
import { DEFAULT_SORT, type SortRules, sortActive, sortTickets } from "./sort"
import { type CardActions, TicketCardView } from "./TicketCardView"

// レーンの入れ替えのドラッグ: レーンの枠に rowProps と markClass、タイトル帯に gripProps（useGripDrag の物）
export interface LaneDrag {
  rowProps: ReturnType<ReturnType<typeof useGripDrag>["dragRowProps"]>
  gripProps: GripProps
  markClass: string
}

export function LaneView({
  project,
  top,
  tour,
  lane,
  tickets,
  workrooms,
  stories,
  maximized,
  folded,
  motion,
  onToggleMaximize,
  drag,
}: {
  project: Project
  top: boolean // プロジェクトの画面の一番上のボード（ほかのプラグインの枠に渡す）
  tour: boolean // 使い方のツアーのランドマークを付けるレーンか（ツアー用のプロジェクトの、最初のレーンだけ）
  lane: LaneInfo
  tickets: readonly Ticket[]
  workrooms: readonly WorkroomRecord[] // ワークルーム全部（担当の鳥を引く）
  stories: readonly Story[] // プロジェクトのストーリー（チケットの番号の頭に付ける）
  maximized: boolean // このレーンだけで広がる
  folded: boolean // ほかのレーンが最大化されている間（畳んで消す）
  motion: MaximizeMotion // 最大化・元に戻すの動き
  onToggleMaximize: () => void
  drag?: LaneDrag // タイトル帯のドラッグでレーンを入れ替える（入れ替えられないときは無い）
}) {
  const t = useMessages(kit)
  const sorts = usePluginState(kit, LANE_SORTS)
  const updateSorts = useUpdatePluginState(kit, LANE_SORTS)
  const rules: SortRules = sorts[project.id]?.[lane.id] ?? DEFAULT_SORT
  const setRules = (next: SortRules) =>
    updateSorts(now => ({ ...now, [project.id]: { ...now[project.id], [lane.id]: next } }))
  const tourRefs = useLaneTourRefs()
  // 練習用のプロジェクトでは、チケットがどのレーンへ動いても、カードを指せる
  const practicing = usePracticeProject() === project.id
  const [trayOpen, setTrayOpen] = useState(false)
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null)
  const settling = motion.lanes.includes(laneInMotion(project.id, lane.id))
  // 短い並びは前後の余裕にほぼ収まるので、見張りを作らない
  const short = tickets.length <= 16
  const observe = useMemo(() => (short ? undefined : cardObserver()), [short])
  const scroll = useAnchorsScroll(kit.name(`lane-cards-${lane.id}`)) // カードの伝言や印を、並びのスクロールで見えている所だけに出す
  const name = lane.name ?? t("Unsorted")
  const size = cardSizeOf(project, lane.id)
  const anchor = useAnchorRef()
  const laneAnchor = lane.id !== UNSORTED ? anchor(lane.id, { subject: PROJECT.id, id: project.id }) : undefined
  const { title: titleLandmark, sort: sortLandmark } = tourRefs
  const titleRef = useMemo(() => {
    if (!tour) return laneAnchor
    return laneAnchor ? joinRefs<HTMLDivElement>(laneAnchor, titleLandmark) : titleLandmark
  }, [tour, laneAnchor, titleLandmark])
  const sortRef = useMemo(() => (tour ? joinRefs(setOpener, sortLandmark) : setOpener), [tour, sortLandmark])
  const ticketOpener = useOpenTicket()
  const openMenu = useContextMenu(TICKET_CONTEXT)
  const workingOf = useWorkingOf(project)
  const visit = usePluginState(kit, CARD_VISIT)
  const litTicket = visit !== NO_STATE && visit.phase === "visiting" ? visit.ticket : null
  // カードに渡す操作は、呼ぶときに今の opener と openMenu を読む（カードが、描き直しのたびに新しい関数を受けて描き直さないため）
  const latest = useRef({ opener: ticketOpener, openMenu })
  useLayoutEffect(() => {
    latest.current = { opener: ticketOpener, openMenu }
  })
  const actions = useMemo<CardActions>(
    () => ({
      observe,
      open: ticket => latest.current.opener.card(ticket),
      menu: (e, ticket) => latest.current.openMenu(e, { ticket }),
      anchor: ticket => anchor(ticket, { subject: TICKET.id, id: ticket }),
    }),
    [anchor, observe],
  )
  return (
    <div
      className={`${styles.lane} ${drag?.markClass ?? ""}`}
      data-max={maximized}
      data-folded={folded}
      inert={folded}
      data-lane={lane.id}
      {...drag?.rowProps}
    >
      <div
        ref={titleRef}
        className={styles.title}
        data-draggable={drag !== undefined}
        {...drag?.gripProps}
        onPointerDown={e => {
          // 帯の中のボタンと並べ方の一覧は、ドラッグのつまみにしない
          if (!(e.target as HTMLElement).closest("button, [role=dialog]")) drag?.gripProps.onPointerDown(e)
        }}
      >
        <button
          ref={sortRef}
          type="button"
          className={styles.sort}
          aria-label={t("Sort cards")}
          title={t("Sort cards")}
          aria-expanded={trayOpen}
          data-active={sortActive(rules)}
          onClick={() => setTrayOpen(v => !v)}
        >
          <SortIcon />
        </button>
        <OneLineText className={styles.laneName} title={name} text={name} />
        {project.laneShows.count ? (
          <span className={styles.count} data-lane-count>{` / ${tickets.length}`}</span>
        ) : null}
        <button
          ref={tour ? tourRefs.maximize : undefined}
          type="button"
          className={styles.max}
          aria-label={maximized ? t("Restore size") : t("Maximize")}
          title={maximized ? t("Restore size") : t("Maximize")}
          onClick={onToggleMaximize}
        >
          {maximized ? <RestoreIcon /> : <MaximizeIcon />}
        </button>
        {trayOpen ? (
          <SortTray rules={rules} opener={opener} onChange={setRules} onClose={() => setTrayOpen(false)} />
        ) : null}
      </div>
      <div ref={scroll} className={styles.cards} data-wrap={maximized && !settling} data-settling={settling}>
        <Slot name={LANE_FRAMES} props={{ project: project.id, lane: lane.id, top }} />
        {sortTickets(
          tickets,
          rules,
          project.tags.map(tag => tag.id),
        ).map((ticket, i) => (
          <TicketCardView
            tour={(tour || practicing) && i === 0 ? tourRefs.card : undefined}
            key={ticket.id}
            initial={i < 8}
            seeking={visit !== NO_STATE && visit.ticket === ticket.id}
            size={size}
            shows={project.cardShows}
            ticket={ticket}
            label={ticketLabelWithStory(ticket, project, stories)}
            tags={tagsOf(project, ticket)}
            assignees={assigneesOf(ticket, workrooms)}
            working={workingOf(ticket)}
            open={ticketOpener.shown(ticket.id)}
            lit={ticket.id === litTicket}
            actions={actions}
          />
        ))}
      </div>
    </div>
  )
}
