// ストーリーの地図: タスクボードの題の帯の下に、プロジェクトのストーリーをストーリーカードとして格子の目に置き、ストーリーの矢印でつないで見せる。
// カードをクリックで選ぶと右にストーリーの枠、ドラッグで別の空いた目へ動かす（離したときに 1 回だけ直す）、ダブルクリックでそのストーリーのボード。
// 選んだカードの右の縁の点から引いて別のカードで離すと矢印を足し、矢印をクリックで選んで Delete で外す。空いた所のドラッグで面をずらし、Ctrl+ホイールで拡大縮小。
// 右の枠の幅は、地図との境目をつかんで変える（ダブルクリックで元の幅。この窓の中だけ）。
// 下の帯に、ストーリーを足す・倍率（［−］100%［＋］）・全体を見せる（全部のストーリーカードが窓に収まる倍率と位置）を置く。選びと倍率は、この窓の中だけ。
// ［＋ ストーリー］は、ストーリーをすぐには足さず、最初の空いた目に未登録のストーリーカード（この窓の中だけ。番号は振らない）を置いて選ぶ。
// 右の枠の入力Formを変えて離れたときに初めて足す（番号が決まる）。選びを外すと、何も足さずに消える（動かす・矢印・ボードへは無い）
// 動かす・矢印を引く・外すは、行えるストーリーにだけ始めさせ、断られたら下の帯の上に出す
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useActions, useAllowedOn, useAllowedOnRecords, useMessages } from "../../../plugin-api/ui"
import {
  type DragEdge,
  IconButton,
  NO_DRAG_EDGE,
  NOT_DRAGGING,
  type PointerDrag,
  Problem,
  SplitHandle,
  usePointerDrag,
} from "../../base/ui"
import { FitIcon, MinusIcon, PlusIcon } from "../icons"
import { kit } from "../kit"
import type { Project } from "../project"
import { ReleaseNotesButton } from "../release-notes/ReleaseNotesButton"
import type { Ticket } from "../ticket"
import { STORY_ADD, STORY_LINK, STORY_UNLINK, STORY_UPDATE } from "./actions"
import {
  arrowRoute,
  CARD_H,
  CARD_W,
  cardRect,
  cellAt,
  edgeToward,
  FACE_H,
  FACE_W,
  fitView,
  nearRoute,
  SIDE_W,
  sideWidthAt,
  ZOOM_MAX,
  ZOOM_MIN,
  zoomed,
} from "./map-geometry"
import { StoryCard } from "./StoryCard"
import styles from "./StoryMap.module.css"
import { type SideShown, StorySide } from "./StorySide"
import { arrowsOf, laneCountsOf, storyChoiceLabel, storyStateOf } from "./shown"
import { type Story, storyLabel } from "./story"
import { arrowShape, firstFreeCell, movableTo, storyIn } from "./story-map"
import { useStoryRefusal } from "./useStoryRefusal"

const NO_SELECTION = "none"
// 選んでいる物: 無し・ストーリー・未登録のストーリーカード
type Selection = { kind: "none" } | { kind: "story"; id: string } | { kind: "unregistered-card" }
const NOTHING: Selection = { kind: "none" }
const UNREGISTERED_CARD: Selection = { kind: "unregistered-card" }
const PROBE = "-" // 行えるかを問うときの名前・矢印の先（中身は、行えるかに関わらない）
type Arrow = { from: string; to: string }
const NO_ARROWS: readonly Arrow[] = []
const HIT = 6 // 矢印を押したとみなす、線からの距離

export function StoryMap({
  project,
  stories,
  tickets,
  onShowStory,
}: {
  project: Project
  stories: readonly Story[] // プロジェクトのストーリー（番号の順）
  tickets: readonly Ticket[] // プロジェクトのチケット（ストーリーの枠の数に使う）
  onShowStory: (story: string) => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const [selected, setSelected] = useState<Selection>(NOTHING)
  const [picked, setPicked] = useState<readonly Arrow[]>(NO_ARROWS) // 選んだ矢印（押した所を通る物を全部）
  const [addedFromUnregistered, setAddedFromUnregistered] = useState<string>(NO_SELECTION) // 未登録のストーリーカードから足したストーリー（枠を作り直さず、入力を続けさせる）
  const [zoom, setZoom] = useState(1)
  const viewport = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLDivElement>(null)
  const [sideWidth, setSideWidth] = useState(SIDE_W)
  const scrollTo = useRef<{ left: number; top: number } | null>(null) // 全体を見せるとき、新しい倍率で描いてから移るスクロールの位置
  const face = useRef<HTMLDivElement>(null)
  const adding = useAllowedOn(STORY_ADD.id, { project: project.id, name: PROBE })
  const canAdd = adding.ok
  const ids = stories.map(s => s.id)
  const movable = useAllowedOnRecords(STORY_UPDATE.id, {}, ids)
  const linkable = useAllowedOnRecords(STORY_LINK.id, { target: PROBE }, ids)
  const unlinkable = useAllowedOnRecords(STORY_UNLINK.id, { target: PROBE }, ids)
  const { refused, check, say } = useStoryRefusal()
  const story = selected.kind === "story" ? stories.find(s => s.id === selected.id) : undefined
  const freeCell = firstFreeCell(stories.map(s => s.pos)) // 未登録のストーリーカードを置く目（無ければ足せない）
  const unregisteredCard = selected.kind === "unregistered-card" && freeCell ? freeCell : undefined

  // 窓の座標を、倍率 1 の面の上の点に
  const toFace = (x: number, y: number) => {
    const r = face.current?.getBoundingClientRect()
    return r ? { x: (x - r.left) / zoom, y: (y - r.top) / zoom } : { x: 0, y: 0 }
  }
  const edge: DragEdge = {
    area: () => {
      const r = viewport.current?.getBoundingClientRect()
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : NO_DRAG_EDGE.area()
    },
    pan: (dx: number, dy: number) => viewport.current?.scrollBy(dx, dy),
  }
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

  // 全体を見せる: 倍率を変え、その倍率で描いた後にスクロールする
  const fit = () => {
    const el = viewport.current
    const to = el
      ? fitView(
          stories.map(s => s.pos),
          { w: el.clientWidth, h: el.clientHeight },
        )
      : undefined
    if (!el || !to) return
    if (to.zoom === zoom) return el.scrollTo(to.left, to.top)
    scrollTo.current = { left: to.left, top: to.top }
    setZoom(to.zoom)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: 倍率が変わって描いた直後に、全体を見せる位置へ移る
  useLayoutEffect(() => {
    const to = scrollTo.current
    scrollTo.current = null
    if (to) viewport.current?.scrollTo(to.left, to.top)
  }, [zoom])

  // Ctrl+ホイールで拡大縮小（ページの拡大を止めるので、受け身でない聞き手で受ける）
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZoom(z => zoomed(z, e.deltaY < 0 ? 1 : -1))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  // 空いた所のドラッグで面をずらす（動かさずに離せば、選びを外す）
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
  const panHandlers = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || e.target !== e.currentTarget || !viewport.current) return
      pan.current = {
        x: e.clientX,
        y: e.clientY,
        left: viewport.current.scrollLeft,
        top: viewport.current.scrollTop,
        moved: false,
      }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const p = pan.current
      if (!p || !viewport.current) return
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      if (!p.moved && Math.hypot(dx, dy) < 4) return
      p.moved = true
      viewport.current.scrollLeft = p.left - dx
      viewport.current.scrollTop = p.top - dy
    },
    onPointerUp: () => {
      if (pan.current && !pan.current.moved) {
        setSelected(NOTHING)
        setPicked(NO_ARROWS)
      }
      pan.current = null
    },
    onPointerCancel: () => {
      pan.current = null
    },
  }

  const add = () => {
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

  // 矢印の線: 両向きは 1 本の両端に矢じり。カードに塞がれた矢印は無い（story-update・story-add が外す）ので描かない
  const cells = stories.map(s => s.pos)
  const lines = arrowsOf(stories).flatMap(({ from, to }) => {
    const both = to.links.includes(from.id)
    if (both && from.id > to.id) return []
    const shape = arrowShape(from.pos, to.pos, cells)
    if (shape === undefined) return []
    const arrows = both
      ? [
          { from: from.id, to: to.id },
          { from: to.id, to: from.id },
        ]
      : [{ from: from.id, to: to.id }]
    return [{ key: `${from.id}>${to.id}`, both, arrows, points: arrowRoute(from.pos, to.pos, shape) }]
  })
  const isPicked = (a: Arrow) => picked.some(p => p.from === a.from && p.to === a.to)
  // 押した所を通る矢印を全部選ぶ（外せるストーリーの物だけ）
  const pickAt = (x: number, y: number) => {
    const p = toFace(x, y)
    setPicked(
      lines
        .filter(l => nearRoute(l.points, p, HIT))
        .flatMap(l => l.arrows)
        .filter(a => unlinkable.has(a.from)),
    )
    setSelected(NOTHING)
    viewport.current?.focus()
  }
  const moving = move.drag === NOT_DRAGGING ? undefined : move.drag
  const linking = link.drag === NOT_DRAGGING ? undefined : link.drag
  const movingTo = moving ? dropCell(moving) : undefined
  const linkFrom = linking ? stories.find(s => s.id === linking.key) : undefined
  const linkTo = linking ? toFace(linking.x, linking.y) : undefined
  const pct = Math.round(zoom * 100)
  const side: SideShown | undefined = story
    ? { kind: "story", story, tickets: tickets.filter(x => x.story === story.id) }
    : unregisteredCard
      ? { kind: "unregistered-card", pos: unregisteredCard }
      : undefined

  return (
    <div className={styles.root} data-story-map={project.id}>
      <div ref={main} className={styles.main}>
        <div
          ref={viewport}
          role="application"
          aria-label={t("Story map")}
          className={styles.viewport}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 矢印を選んで Delete で外すために、面が焦点を受ける
          tabIndex={0}
          onKeyDown={onKeyDown}
        >
          <div className={styles.sizer} style={{ width: FACE_W * zoom, height: FACE_H * zoom }}>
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
                    markerWidth="8"
                    markerHeight="8"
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
                ? "unregistered-card"
                : side.story.id
            }
            project={project}
            shown={side}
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
      <div className={styles.footer}>
        {/* ビジターの窓では出さない */}
        {canAdd || !adding.hidden ? (
          <button type="button" className={styles.footerButton} disabled={!canAdd || !freeCell} onClick={add}>
            <PlusIcon />
            {t("Story")}
          </button>
        ) : null}
        <ReleaseNotesButton project={project.id} className={styles.footerButton} />
        <span className={styles.spacer} />
        <IconButton small label={t("Zoom out")} disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(z => zoomed(z, -1))}>
          <MinusIcon />
        </IconButton>
        <span className={styles.zoom} aria-live="polite">
          {pct}%
        </span>
        <IconButton small label={t("Zoom in")} disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(z => zoomed(z, 1))}>
          <PlusIcon />
        </IconButton>
        <IconButton small label={t("Show the whole map")} disabled={stories.length === 0} onClick={fit}>
          <FitIcon />
        </IconButton>
      </div>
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
