// ストーリーの地図: タスクボードの題の帯の下に、プロジェクトのストーリーをストーリーカードとして格子の目に置き、ストーリーの矢印でつないで見せる。
// カードをクリックで選ぶと右にストーリーの枠、ドラッグで別の空いた目へ動かす（離したときに 1 回だけ直す）、ダブルクリックでそのストーリーのボード。
// 選んだカードの右の縁の点から引いて別のカードで離すと矢印を足し、矢印をクリックで選んで Delete で外す。空いた所のドラッグで面をずらし、Ctrl+ホイールで拡大縮小。
// 右の枠の幅は、地図との境目をつかんで変える（ダブルクリックで元の幅。この窓の中だけ）。
// 下の帯に、ストーリーを足す・倍率（［−］100%［＋］）・全体を見せる（全部のストーリーカードが窓に収まる倍率と位置）を置く。選びと倍率は、この窓の中だけ。
// ［＋ ストーリー］は、ストーリーをすぐには足さず、最初の空いた目に未登録のストーリーカード（この窓の中だけ。番号は振らない）を置いて選ぶ。
// 右の枠の入力Formを変えて離れたときに初めて足す（番号が決まる）。選びを外すと、何も足さずに消える（動かす・矢印・ボードへは無い）
// 動かす・矢印を引く・外すは、行えるストーリーにだけ始めさせ、断られたら下の帯の上に出す
import { type KeyboardEvent, type Ref, useMemo, useRef, useState } from "react"
import { PROBE_ARG, useActions, useAllowedOn, useAllowedOnRecords, useMessages } from "../../../plugin-api/ui"
import {
  joinRefs,
  NOT_DRAGGING,
  type PointerDrag,
  Problem,
  SplitHandle,
  useAnchorsScroll,
  usePointerDrag,
  useScreenRegionRef,
} from "../../base/ui"
import { kit } from "../kit"
import type { Project } from "../project"
import type { Ticket } from "../ticket"
import { useStoryMapTour } from "../tour/map-refs"
import { STORY_ADD, STORY_LINK, STORY_UNLINK, STORY_UPDATE } from "./actions"
import {
  boxOfCards,
  CARD_H,
  CARD_W,
  cardRect,
  cellAt,
  edgeToward,
  FACE_H,
  FACE_W,
  SIDE_W,
  sideWidthAt,
} from "./map-geometry"
import { StoryCard } from "./StoryCard"
import styles from "./StoryMap.module.css"
import { StoryMapFooter } from "./StoryMapFooter"
import { type SideShown, StorySide } from "./StorySide"
import { arrowLinesOf, arrowsAt, laneCountsOf, storyChoiceLabel, storyStateOf } from "./shown"
import { type Story, storyLabel } from "./story"
import { arrowShape, firstFreeCell, movableTo, storyIn } from "./story-map"
import { useStoryMapViewport } from "./useStoryMapViewport"
import { useStoryRefusal } from "./useStoryRefusal"

const NO_SELECTION = "none"
// 選んでいる物: 無し・ストーリー・未登録のストーリーカード
type Selection = { kind: "none" } | { kind: "story"; id: string } | { kind: "unregistered-card" }
const NOTHING: Selection = { kind: "none" }
const UNREGISTERED_CARD: Selection = { kind: "unregistered-card" }
type Arrow = { from: string; to: string }
const NO_ARROWS: readonly Arrow[] = []
const HIT = 6 // 矢印を押したとみなす、線からの距離

export function StoryMap({
  project,
  stories,
  tickets,
  onShowStory,
  ref,
}: {
  project: Project
  stories: readonly Story[] // プロジェクトのストーリー（番号の順）
  tickets: readonly Ticket[] // プロジェクトのチケット（ストーリーの枠の数に使う）
  onShowStory: (story: string) => void
  ref?: Ref<HTMLDivElement> | undefined // 使い方のツアーのランドマーク（最初に出ているタスクボードの物だけ）
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const [chosen, setSelected] = useState<Selection>(NOTHING)
  const [picked, setPicked] = useState<readonly Arrow[]>(NO_ARROWS) // 選んだ矢印（押した所を通る物を全部）
  const [addedFromUnregistered, setAddedFromUnregistered] = useState<string>(NO_SELECTION) // 未登録のストーリーカードから足したストーリー（枠を作り直さず、入力を続けさせる）
  const [unregisteredNo, setUnregisteredNo] = useState(0) // 何枚目の未登録のストーリーカードか（置くたびに、枠を空の入力Form で出し直す）
  const [sideWidth, setSideWidth] = useState(SIDE_W)
  const main = useRef<HTMLDivElement>(null)
  // 空いた所を押すだけなら、選びを外す
  const { zoom, zoomBy, viewport, face, toFace, edge, fit, panHandlers } = useStoryMapViewport(() => {
    setSelected(NOTHING)
    setPicked(NO_ARROWS)
  })
  const scroll = useAnchorsScroll(kit.name("story-map")) // 中の物の伝言や印を、スクロールで見えている所だけに出す
  const faceRegion = useScreenRegionRef(kit.name("story-map-face")) // 面が枠より小さくても、囲んだ所が倍率に付いて動くように、面の大きさの入れ物が名乗る
  const viewportRef = useMemo(
    () =>
      joinRefs<HTMLDivElement>(el => {
        viewport.current = el
      }, scroll),
    [viewport, scroll],
  )
  const adding = useAllowedOn(STORY_ADD.id, { project: project.id, name: PROBE_ARG })
  const canAdd = adding.ok
  const ids = stories.map(s => s.id)
  const movable = useAllowedOnRecords(STORY_UPDATE.id, {}, ids)
  const linkable = useAllowedOnRecords(STORY_LINK.id, { target: PROBE_ARG }, ids)
  const unlinkable = useAllowedOnRecords(STORY_UNLINK.id, { target: PROBE_ARG }, ids)
  const { refused, check, say } = useStoryRefusal()
  const tour = useStoryMapTour(project.id)
  // ツアーがストーリーを選んでいる間は、それを選んでいることにする
  const selected: Selection = tour?.selected === undefined ? chosen : { kind: "story", id: tour.selected }
  const story = selected.kind === "story" ? stories.find(s => s.id === selected.id) : undefined
  const freeCell = firstFreeCell(stories.map(s => s.pos)) // 未登録のストーリーカードを置く目（無ければ足せない）
  const unregisteredCard = selected.kind === "unregistered-card" && freeCell ? freeCell : undefined

  // 掴んだカードの真ん中のある目（ドラッグの様子 d から）
  const dropCell = (d: PointerDrag<string>) => {
    const p = toFace(d.x - d.grab.x + (CARD_W * zoom) / 2, d.y - d.grab.y + (CARD_H * zoom) / 2)
    return cellAt(p.x, p.y)
  }
  const move = usePointerDrag<string>(d => {
    const cell = dropCell(d)
    if (movableTo(stories, d.key, cell)) check(actions.perform(STORY_UPDATE.id, { pos: cell }, { record: d.key }))
  }, edge)
  const link = usePointerDrag<string>(d => {
    const p = toFace(d.x, d.y)
    const target = storyIn(stories, cellAt(p.x, p.y))
    const from = stories.find(s => s.id === d.key)
    if (!target || !from || target.id === d.key) return
    if (
      arrowShape(
        from.pos,
        target.pos,
        stories.map(s => s.pos),
      ) === undefined
    )
      return say(kit.message("A card is in the way of the arrow"))
    check(actions.perform(STORY_LINK.id, { target: target.id }, { record: d.key }))
  }, edge)

  const add = () => {
    if (selected.kind !== "unregistered-card") {
      setUnregisteredNo(n => n + 1)
      setAddedFromUnregistered(NO_SELECTION)
    }
    setSelected(UNREGISTERED_CARD)
    setPicked(NO_ARROWS)
  }
  const select = (id: string) => {
    setSelected({ kind: "story", id })
    setPicked(NO_ARROWS)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === "Delete" || e.key === "Backspace") && picked.length > 0) {
      e.preventDefault()
      for (const a of picked) check(actions.perform(STORY_UNLINK.id, { target: a.to }, { record: a.from }))
      setPicked(NO_ARROWS)
    }
  }

  const lines = arrowLinesOf(stories)
  const tourStory = tour && stories.find(s => s.id === tour.story)
  const tourArrow = tour && lines.find(l => l.arrows.some(a => a.from === tour.story))
  const tourNext = tourArrow && stories.find(s => tourArrow.arrows.some(a => a.from === tour?.story && a.to === s.id))
  const isPicked = (a: Arrow) => picked.some(p => p.from === a.from && p.to === a.to)
  // 押した所を通る矢印を全部選ぶ（外せるストーリーの物だけ）
  const pickAt = (x: number, y: number) => {
    setPicked(arrowsAt(lines, toFace(x, y), HIT, unlinkable))
    setSelected(NOTHING)
    viewport.current?.focus()
  }
  const moving = move.drag === NOT_DRAGGING ? undefined : move.drag
  const linking = link.drag === NOT_DRAGGING ? undefined : link.drag
  const movingTo = moving ? dropCell(moving) : undefined
  const linkFrom = linking ? stories.find(s => s.id === linking.key) : undefined
  const linkTo = linking ? toFace(linking.x, linking.y) : undefined
  const side: SideShown | undefined = story
    ? { kind: "story", story, tickets: tickets.filter(x => x.story === story.id) }
    : unregisteredCard
      ? { kind: "unregistered-card", pos: unregisteredCard }
      : undefined

  return (
    <div ref={ref} className={styles.root} data-story-map={project.id}>
      <div ref={main} className={styles.main}>
        <div
          ref={viewportRef}
          role="application"
          aria-label={t("Story map")}
          className={styles.viewport}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 矢印を選んで Delete で外すために、面が焦点を受ける
          tabIndex={0}
          onKeyDown={onKeyDown}
        >
          <div ref={faceRegion} className={styles.sizer} style={{ width: FACE_W * zoom, height: FACE_H * zoom }}>
            <div
              ref={face}
              className={styles.face}
              style={{ width: FACE_W, height: FACE_H, transform: `scale(${zoom})` }}
              {...panHandlers}
            >
              {moving && movingTo && movableTo(stories, moving.key, movingTo) ? (
                <div className={styles.target} style={rectStyle(cardRect(movingTo))} />
              ) : null}
              <svg className={styles.arrows} width={FACE_W} height={FACE_H} aria-hidden="true">
                <defs>
                  <marker
                    id={`story-arrow-${project.id}`}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerUnits="userSpaceOnUse"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                  >
                    <path d="M0 0L10 5L0 10z" className={styles.head} />
                  </marker>
                </defs>
                {[...lines]
                  .sort((a, b) => Number(a.arrows.some(isPicked)) - Number(b.arrows.some(isPicked)))
                  .map(l => {
                    const d = l.points.map(p => `${p.x},${p.y}`).join(" ")
                    const head = `url(#story-arrow-${project.id})`
                    return (
                      <g key={l.key} data-story-arrow={l.key} data-selected={l.arrows.some(isPicked)}>
                        <polyline
                          points={d}
                          className={styles.arrow}
                          markerEnd={head}
                          {...(l.both ? { markerStart: head } : {})}
                        />
                        {l.arrows.some(a => unlinkable.has(a.from)) ? (
                          // biome-ignore lint/a11y/noStaticElementInteractions: 矢印はポインタで選ぶ（キーでは選ばない。AI は story-unlink で外せる）
                          <polyline
                            points={d}
                            className={styles.arrowHit}
                            onPointerDown={ev => ev.stopPropagation()}
                            onClick={ev => pickAt(ev.clientX, ev.clientY)}
                          />
                        ) : null}
                      </g>
                    )
                  })}
                {linkFrom && linkTo ? (
                  <line
                    {...lineTo(edgeToward(cardRect(linkFrom.pos), linkTo), linkTo)}
                    className={styles.arrow}
                    markerEnd={`url(#story-arrow-${project.id})`}
                  />
                ) : null}
              </svg>
              {stories.map(s => {
                const own = tickets.filter(x => x.story === s.id)
                const state = storyStateOf(s, own, project)
                return (
                  <StoryCard
                    key={s.id}
                    label={storyLabel(project.storyPrefix, s.number)}
                    name={`${storyChoiceLabel(project.storyPrefix, s)}${state === "in-progress" ? ` ${t("In progress")}` : ""}`}
                    story={s}
                    state={state}
                    counts={state === "in-progress" ? laneCountsOf(own, project) : undefined}
                    selected={selected.kind === "story" && s.id === selected.id}
                    at={
                      moving?.key === s.id
                        ? ghostRect(toFace(moving.x - moving.grab.x, moving.y - moving.grab.y))
                        : cardRect(s.pos)
                    }
                    dragging={moving?.key === s.id}
                    moveHandlers={movable.has(s.id) ? move.handlers(s.id) : undefined}
                    linkHandlers={linkable.has(s.id) ? link.handlers(s.id) : undefined}
                    onSelect={() => select(s.id)}
                    onOpen={() => onShowStory(s.id)}
                  />
                )
              })}
              {tourStory ? (
                <div
                  ref={tour?.card}
                  className={styles.tourSpot}
                  style={rectStyle(
                    boxOfCards(tourNext ? [tourStory.pos, tourNext.pos] : [tourStory.pos], tourArrow?.points ?? []),
                  )}
                />
              ) : null}
              {unregisteredCard ? (
                <div
                  className={styles.card}
                  style={rectStyle(cardRect(unregisteredCard))}
                  data-unregistered-card={project.id}
                  data-selected={true}
                >
                  <span className={styles.cardLabel} />
                  <span className={styles.cardName}>{t("New story")}</span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
        {side ? (
          <SplitHandle
            direction="row"
            frame={main}
            onMove={(at, length) => setSideWidth(sideWidthAt(at, length))}
            onReset={() => setSideWidth(SIDE_W)}
            className={styles.sideSplitter}
            data-side-splitter
          />
        ) : null}
        {side ? (
          <StorySide
            width={sideWidth}
            key={
              side.kind === "unregistered-card" || side.story.id === addedFromUnregistered
                ? `unregistered-card:${unregisteredNo}`
                : side.story.id
            }
            project={project}
            shown={side}
            tour={tour}
            onShowBoard={() => story && onShowStory(story.id)}
            onAdded={id => {
              setAddedFromUnregistered(id)
              setSelected({ kind: "story", id })
            }}
            onDiscard={() => setSelected(NOTHING)}
          />
        ) : null}
      </div>
      {refused ? (
        <div className={styles.refused}>
          <Problem>{refused}</Problem>
        </div>
      ) : null}
      <StoryMapFooter
        project={project.id}
        add={{ shown: canAdd || !adding.hidden, enabled: canAdd && Boolean(freeCell), run: add }}
        addRef={tour?.add}
        zoomRef={tour?.zoom}
        zoom={zoom}
        onZoom={zoomBy}
        onFit={stories.length === 0 ? undefined : () => fit(stories.map(s => s.pos))}
      />
    </div>
  )
}

const rectStyle = (r: { x: number; y: number; w: number; h: number }) => ({
  left: r.x,
  top: r.y,
  width: r.w,
  height: r.h,
})
const ghostRect = (p: { x: number; y: number }) => ({ x: p.x, y: p.y, w: CARD_W, h: CARD_H })
const lineTo = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
