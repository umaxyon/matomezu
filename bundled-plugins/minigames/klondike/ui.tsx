// Klondike views: the head band (time, score, moves, [Hint], [Undo], [x]) and the table (stock, flipped cards, 4 foundations, 7 tableau piles).
// Pressing the stock flips it. Pressing a face-up card sends it where it can go (the foundation first), and dragging puts it where you want. The AI's hint marks the card and its destination, with the reason.
// On a win, cards leave the foundations one by one, bouncing and leaving trails, and many birds fly around (click to end). The game pack screen draws KlondikeAreaView
import { ActionButton, EmojiText, useActions, useMessages, usePluginFileUrl, useRecords } from "matomezu/ui"
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react"
import { clock, useTick } from "../common/clock"
import { kit } from "../kit"
import {
  KLONDIKE_DRAW,
  KLONDIKE_END,
  KLONDIKE_GAME,
  KLONDIKE_HINT_ASK,
  KLONDIKE_MOVE,
  KLONDIKE_UNDO,
  type KlondikeGame,
} from "."
import { autoTarget, type Card, isRed, type Pile, rankOf, suitOf, type Table } from "./game/rules"
import styles from "./ui.module.css"

const PLUGIN = kit.id
const SUIT_FILES = ["spade-fukurou", "heart-inko", "club-suzume", "diamond-buncho"]
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
const suitFile = (c: Card) => `cards/${SUIT_FILES[suitOf(c)]}.svg`
const faceFile = (c: Card) => `cards/${RANKS[rankOf(c) - 1]}-${isRed(c) ? "red" : "black"}.svg`

// Tables not closed (a won table is shown until it is ended)
export function useKlondike(): KlondikeGame | undefined {
  return useKlondikeLeft()[0]
}

// Tables not ended (newest first)
function useKlondikeLeft(): readonly KlondikeGame[] {
  const games = useRecords(KLONDIKE_GAME.id, {
    where: [],
    order: { key: "startedAt", dir: "desc" },
    limit: 20,
  }) as readonly KlondikeGame[]
  return games.filter(g => g.status !== "ended")
}

// Decide the card size and the places from the table width (a card is 5:7). The gap up and down stays small on a wide table, so the cards sit at the top
type Layout = { cw: number; ch: number; gap: number; x: (i: number) => number; top: number; rows: number }
function layoutOf(width: number): Layout {
  const cw = Math.max(44, Math.min(100, Math.floor((width - 8 * 14) / 7)))
  const gap = Math.max(8, Math.floor((width - 7 * cw) / 8))
  const top = Math.min(gap, Math.max(8, Math.round(cw * 0.16)))
  return {
    cw,
    ch: Math.round(cw * 1.4),
    gap,
    x: i => gap + i * (cw + gap),
    top,
    rows: top * 2 + Math.round(cw * 1.4),
  }
}
const downStep = (l: Layout) => Math.round(l.cw * 0.12)
const upStep = (l: Layout) => Math.round(l.cw * 0.3)

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(700)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ob = new ResizeObserver(() => setW(el.clientWidth))
    ob.observe(el)
    setW(el.clientWidth)
    return () => ob.disconnect()
  }, [])
  return [ref, w]
}

// One card (face-up has the rank and suit in the corners; the middle is a bird's face for a face card, otherwise a large suit)
function CardFace({ card, cw }: { card: Card; cw: number }) {
  const url = usePluginFileUrl()
  const face = rankOf(card) > 10
  return (
    <span className={styles.face} data-red={isRed(card)} style={{ fontSize: Math.max(11, Math.round(cw * 0.17)) }}>
      <span className={styles.corner}>
        <span>{RANKS[rankOf(card) - 1]}</span>
        <img src={url(PLUGIN, suitFile(card))} alt="" width={12} height={12} />
      </span>
      <img
        className={styles.middle}
        src={url(PLUGIN, face ? faceFile(card) : suitFile(card))}
        alt=""
        width={Math.round(cw * (face ? 0.7 : 0.42))}
      />
    </span>
  )
}

function CardBack() {
  const url = usePluginFileUrl()
  return <img className={styles.back} src={url(PLUGIN, "cards/back.svg")} alt="" draggable={false} />
}

// Head band
function HeadView({ game }: { game: KlondikeGame }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const now = useTick(game.status === "playing")
  const until = game.endedAt ? Date.parse(game.endedAt) : now
  const on = { record: game.id }
  return (
    <div className={styles.head}>
      <span className={styles.name}>{t("klondike")}</span>
      <span className={styles.stat} title={t("Time")}>{`⏱ ${clock(until - Date.parse(game.startedAt))}`}</span>
      <span className={styles.stat}>{`${t("Score")} ${game.score}`}</span>
      <span className={styles.stat}>{t("{n} moves", { n: game.moves })}</span>
      <span className={styles.tools}>
        {game.helper && game.status === "playing" ? (
          <ActionButton
            disabled={game.waiting !== undefined}
            onClick={() => perform(KLONDIKE_HINT_ASK.id, { workroom: game.helper ?? "" }, on)}
          >
            {t("Hint")}
          </ActionButton>
        ) : null}
        {game.status === "playing" ? (
          <ActionButton disabled={game.history.length === 0} onClick={() => perform(KLONDIKE_UNDO.id, {}, on)}>
            {t("Undo")}
          </ActionButton>
        ) : null}
        <button
          type="button"
          className={styles.close}
          aria-label={t("End this game")}
          title={t("End this game")}
          onClick={() => perform(KLONDIKE_END.id, {}, on)}
        >
          ×
        </button>
      </span>
    </div>
  )
}

function NoteView({ game }: { game: KlondikeGame }) {
  const t = useMessages(kit)
  if (game.status === "won") return <p className={styles.note}>{`${t("Cleared!")} ${t("Score")} ${game.score}`}</p>
  if (game.waiting) return <p className={styles.note}>{t("Asking for a hint")}</p>
  if (game.stopped)
    return (
      <p className={styles.note}>
        <EmojiText text={t("The hint did not arrive: {reason}", { reason: game.stopped })} />
      </p>
    )
  if (game.hint)
    return (
      <p className={styles.note}>
        {`💡 ${game.hint.from === "stock" ? t("Hint: draw from the stock") : t("Hint: move here")} — `}
        <EmojiText text={game.hint.reason} />
      </p>
    )
  return null
}

// The cards being held: count cards from the top of from, and the offset from where it was pressed
type Drag = { from: Pile; count: number; x0: number; y0: number; dx: number; dy: number; moved: boolean }

// The pile (a foundation slot or a tableau pile) at the point (x, y) on the table
function pileAt(l: Layout, x: number, y: number): Pile | undefined {
  const i = Math.floor((x - l.gap / 2) / (l.cw + l.gap))
  if (i < 0 || i > 6) return undefined
  if (y < l.rows) return i >= 3 ? `f${i - 3}` : undefined
  return `t${i}`
}

function TableView({ game, l }: { game: KlondikeGame; l: Layout }) {
  const { perform } = useActions()
  const t = useMessages(kit)
  const on = { record: game.id }
  const table: Table = game.table
  const [drag, setDrag] = useState<Drag>()
  const ref = useRef<HTMLDivElement>(null)
  const playing = game.status === "playing"
  const hint = game.hint
  const hintTo = hint?.to

  const tap = (from: Pile, count: number) => {
    const to = autoTarget(table, from, count)
    if (to) perform(KLONDIKE_MOVE.id, { from, to, count }, on)
  }
  const grab = (from: Pile, count: number) => (e: PointerEvent) => {
    if (!playing || e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ from, count, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false })
  }
  const follow = (e: PointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.x0
    const dy = e.clientY - drag.y0
    setDrag({ ...drag, dx, dy, moved: drag.moved || Math.abs(dx) + Math.abs(dy) > 4 })
  }
  const drop = (e: PointerEvent) => {
    if (!drag) return
    setDrag(undefined)
    if (!drag.moved) return tap(drag.from, drag.count)
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const to = pileAt(l, e.clientX - box.left, e.clientY - box.top)
    if (to && to !== drag.from) perform(KLONDIKE_MOVE.id, { from: drag.from, to, count: drag.count }, on)
  }
  const dragged = (from: Pile, k: number, size: number) =>
    drag?.moved && drag.from === from && k >= size - drag.count
      ? { transform: `translate(${drag.dx}px, ${drag.dy}px)`, zIndex: 100 + k }
      : undefined
  const hinted = (from: Pile, k: number, size: number) =>
    hint !== undefined && hint.from === from && k >= size - (hint.count ?? 1)

  const cardProps = (from: Pile, k: number, size: number, count: number) => ({
    onPointerDown: grab(from, count),
    onPointerMove: follow,
    onPointerUp: drop,
    "data-hint": hinted(from, k, size) || undefined,
  })
  const pos = (x: number, y: number) => ({ left: x, top: y, width: l.cw, height: l.ch })
  const waste = table.waste.slice(-(game.draw === 3 ? 3 : 1))
  const height =
    l.rows +
    Math.max(...table.tableau.map(c => c.down.length * downStep(l) + Math.max(0, c.up.length - 1) * upStep(l) + l.ch)) +
    l.top

  return (
    <div ref={ref} className={styles.table} style={{ height }}>
      <button
        type="button"
        className={styles.slot}
        style={pos(l.x(0), l.top)}
        aria-label={t("Draw from the stock")}
        data-hint={hint?.from === "stock" || undefined}
        disabled={!playing}
        onClick={() => perform(KLONDIKE_DRAW.id, {}, on)}
      >
        {table.stock.length > 0 ? <CardBack /> : <span className={styles.again}>↻</span>}
      </button>
      {waste.map((c, k) => {
        const top = k === waste.length - 1
        return (
          <div
            key={c}
            className={styles.card}
            style={{ ...pos(l.x(1) + k * Math.round(l.cw * 0.22), l.top), ...(top ? dragged("waste", 0, 1) : {}) }}
            {...(top && playing ? cardProps("waste", 0, 1, 1) : {})}
          >
            <CardFace card={c} cw={l.cw} />
          </div>
        )
      })}
      {table.foundations.map((f, i) => {
        const p = `f${i}`
        const c = f[f.length - 1]
        return (
          <div key={p} className={styles.slot} style={pos(l.x(3 + i), l.top)} data-target={hintTo === p || undefined}>
            {f.length > 1 ? (
              <div className={styles.card} style={{ ...pos(0, 0) }}>
                <CardFace card={f[f.length - 2] as Card} cw={l.cw} />
              </div>
            ) : null}
            {c !== undefined ? (
              <div
                className={styles.card}
                style={{ ...pos(0, 0), ...dragged(p, 0, 1) }}
                {...(playing ? cardProps(p, 0, 1, 1) : {})}
              >
                <CardFace card={c} cw={l.cw} />
              </div>
            ) : null}
          </div>
        )
      })}
      {table.tableau.map((col, i) => {
        const p = `t${i}`
        const y0 = l.rows
        return (
          <div key={p}>
            <div className={styles.slot} style={pos(l.x(i), y0)} data-target={hintTo === p || undefined} />
            {col.down.map((c, k) => (
              <div key={c} className={styles.card} style={pos(l.x(i), y0 + k * downStep(l))}>
                <CardBack />
              </div>
            ))}
            {col.up.map((c, k) => (
              <div
                key={c}
                className={styles.card}
                style={{
                  ...pos(l.x(i), y0 + col.down.length * downStep(l) + k * upStep(l)),
                  ...dragged(p, k, col.up.length),
                }}
                {...(playing ? cardProps(p, k, col.up.length, col.up.length - k) : {})}
              >
                <CardFace card={c} cw={l.cw} />
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

// Motion on a win: add trails of bouncing cards to the lower canvas, and redraw the flying birds on the upper canvas every frame. Pressing ends it
function WinView({ game, l }: { game: KlondikeGame; l: Layout }) {
  const { perform } = useActions()
  const t = useMessages(kit)
  const url = usePluginFileUrl()
  const trail = useRef<HTMLCanvasElement>(null)
  const birds = useRef<HTMLCanvasElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: start the motion only once, when the won table appears
  useEffect(() => {
    const a = trail.current
    const b = birds.current
    if (!a || !b) return
    const w = a.parentElement?.clientWidth ?? 800
    const h = a.parentElement?.clientHeight ?? 600
    for (const c of [a, b]) {
      c.width = w
      c.height = h
    }
    const ta = a.getContext("2d")
    const tb = b.getContext("2d")
    if (!ta || !tb) return
    const load = (path: string) => {
      const img = new Image()
      img.src = url(PLUGIN, path)
      return img
    }
    const suits = SUIT_FILES.map(s => load(`cards/${s}.svg`))
    const faces = new Map<string, HTMLImageElement>()
    for (const r of ["J", "Q", "K"])
      for (const c of ["red", "black"]) faces.set(`${r}-${c}`, load(`cards/${r}-${c}.svg`))
    // Bouncing cards: in order from K, one from each of the 4 foundations
    const queue: Card[] = []
    for (let r = 13; r >= 1; r--) for (let s = 0; s < 4; s++) queue.push(s * 13 + r - 1)
    let flying: { c: Card; x: number; y: number; vx: number; vy: number } | undefined
    const launch = () => {
      const c = queue.shift()
      if (c === undefined) return
      const s = suitOf(c)
      const vx = (Math.random() * 4 + 2) * (Math.random() < 0.5 ? -1 : 1)
      flying = { c, x: l.x(3 + s), y: l.top, vx, vy: -Math.random() * 6 }
    }
    const drawCard = (c: Card, x: number, y: number) => {
      ta.fillStyle = "#fff"
      ta.strokeStyle = "#666"
      ta.beginPath()
      ta.roundRect(x, y, l.cw, l.ch, 5)
      ta.fill()
      ta.stroke()
      ta.fillStyle = isRed(c) ? "#c12542" : "#202337"
      ta.font = `bold ${Math.max(11, Math.round(l.cw * 0.17))}px sans-serif`
      ta.fillText(RANKS[rankOf(c) - 1] as string, x + 5, y + Math.round(l.cw * 0.2))
      const suit = suits[suitOf(c)] as HTMLImageElement
      if (suit.complete) ta.drawImage(suit, x + 5, y + Math.round(l.cw * 0.25), 12, 12)
      const mid = rankOf(c) > 10 ? faces.get(`${RANKS[rankOf(c) - 1]}-${isRed(c) ? "red" : "black"}`) : suit
      const size = Math.round(l.cw * (rankOf(c) > 10 ? 0.7 : 0.42))
      if (mid?.complete) ta.drawImage(mid, x + (l.cw - size) / 2, y + (l.ch - size) / 2, size, size)
    }
    // Birds: fly across in waves. The count comes from the table size
    const flock = Array.from({ length: Math.round((w * h) / 9000) }, () => ({
      s: Math.floor(Math.random() * 4),
      x: Math.random() * w,
      y: Math.random() * h,
      v: (Math.random() * 2.5 + 1.5) * (Math.random() < 0.5 ? -1 : 1),
      a: Math.random() * 30 + 10,
      p: Math.random() * Math.PI * 2,
      size: Math.random() * 18 + 18,
    }))
    let frame = 0
    let raf = 0
    const step = () => {
      frame++
      if (!flying) launch()
      if (flying) {
        flying.vy += 0.6
        flying.x += flying.vx
        flying.y += flying.vy
        if (flying.y > h - l.ch) {
          flying.y = h - l.ch
          flying.vy = -flying.vy * 0.75
        }
        drawCard(flying.c, flying.x, flying.y)
        if (flying.x < -l.cw || flying.x > w) flying = undefined
      }
      tb.clearRect(0, 0, w, h)
      for (const bird of flock) {
        bird.x += bird.v
        if (bird.x < -40) bird.x = w + 20
        if (bird.x > w + 40) bird.x = -20
        const y = bird.y + Math.sin(frame / 12 + bird.p) * bird.a
        const img = suits[bird.s] as HTMLImageElement
        if (!img.complete) continue
        tb.save()
        tb.translate(bird.x, y)
        if (bird.v < 0) tb.scale(-1, 1)
        tb.drawImage(
          img,
          -bird.size / 2,
          -bird.size / 2,
          bird.size,
          bird.size * (1 + Math.sin(frame / 4 + bird.p) * 0.15),
        )
        tb.restore()
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <button
      type="button"
      className={styles.win}
      aria-label={t("Click to end")}
      title={t("Click to end")}
      onClick={() => perform(KLONDIKE_END.id, {}, { record: game.id })}
    >
      <canvas ref={trail} className={styles.canvas} />
      <canvas ref={birds} className={styles.canvas} />
    </button>
  )
}

// Picture of the card for choosing the game: real cards (face-up and face-down) drawn small on the green felt in a fixed layout
const PICTURE: readonly { card?: Card; x: number; y: number }[] = [
  { x: 4, y: 4 },
  { card: 19, x: 32, y: 4 },
  { card: 12, x: 4, y: 46 },
  { card: 37, x: 32, y: 46 },
]
export function KlondikePictureView() {
  const cw = 26
  return (
    <div className={styles.picture} aria-hidden>
      {PICTURE.map(p => (
        <span
          key={`${p.x}-${p.y}`}
          className={styles.card}
          style={{ left: p.x, top: p.y, width: cw, height: cw * 1.4 }}
        >
          {p.card === undefined ? <CardBack /> : <CardFace card={p.card} cw={cw} />}
        </span>
      ))}
    </div>
  )
}

export function KlondikeAreaView({ game }: { game: KlondikeGame }) {
  const [ref, width] = useWidth()
  const l = layoutOf(width)
  return (
    <div className={styles.area}>
      <HeadView game={game} />
      <NoteView game={game} />
      <div ref={ref} className={styles.felt}>
        <TableView game={game} l={l} />
        {game.status === "won" ? <WinView game={game} l={l} /> : null}
      </div>
    </div>
  )
}
