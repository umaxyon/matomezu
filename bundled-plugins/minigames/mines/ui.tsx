// Mines views: the board (click to open, right-click to flag, click a number with as many flags around it to open the squares around it; the AI's hint marks the cell with the reason), the head band (difficulty, mines left, time, [Hint], [x])
// and the result over the board when the game is won or lost (a picture with a short motion and [Again]; pressing it elsewhere hides it to see the board).
// Beginner is a card at the head of the working lane of the top board of the task board (slot lane-frames); intermediate is a frame with the same width and look as a lane, to the right of that board's lanes (slot plugin-frames);
// expert is shown in the content area (the game pack screen draws MinesAreaView)

import {
  ActionButton,
  defineWidget,
  EmojiText,
  useActions,
  useMessages,
  usePluginFileUrl,
  useRecords,
} from "matomezu/ui"
import { type MouseEvent, useState } from "react"
import { clock, useTick } from "../common/clock"
import { kit } from "../kit"
import { MINES_END, MINES_FLAG, MINES_GAME, MINES_HINT_ASK, MINES_OPEN, MINES_START, type MinesGame } from "."
import { BOOM, FLAG, HIDDEN, minesLeft } from "./game/rules"
import styles from "./ui.module.css"

type Place = MinesGame["place"]

// The boards of place not closed (a finished board is shown until closed with [x])
export function useMinesOn(place: Place): MinesGame | undefined {
  return useMinesLeft(place)[0]
}

// The boards of place not ended (newest first)
export function useMinesLeft(place: Place): readonly MinesGame[] {
  const games = useRecords(MINES_GAME.id, {
    where: [],
    order: { key: "startedAt", dir: "desc" },
    limit: 20,
  }) as readonly MinesGame[]
  return games.filter(g => g.place === place && g.status !== "ended")
}

// Parts of the head: the mines left and the time, [Hint] (only while playing with an AI to ask), and [x]
function StatsView({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  const now = useTick(game.status === "playing")
  const left = minesLeft({ w: game.w, h: game.h, count: game.count, cells: game.cells })
  const until = game.endedAt ? Date.parse(game.endedAt) : now
  return (
    <>
      <span className={styles.stat} title={t("Mines left")}>{`💣 ${left}`}</span>
      <span className={styles.stat} title={t("Time")}>{`⏱ ${clock(until - Date.parse(game.startedAt))}`}</span>
    </>
  )
}

function HintButton({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  if (!game.helper || game.status !== "playing") return null
  return (
    <ActionButton
      disabled={game.waiting !== undefined}
      onClick={() => perform(MINES_HINT_ASK.id, { workroom: game.helper ?? "" }, { record: game.id })}
    >
      {t("Hint")}
    </ActionButton>
  )
}

function EndButton({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  return (
    <button
      type="button"
      className={styles.close}
      aria-label={t("End this game")}
      title={t("End this game")}
      onClick={() => perform(MINES_END.id, {}, { record: game.id })}
    >
      ×
    </button>
  )
}

// Head: the name (game and difficulty), mines left, time, [Hint], [x]. A card is narrow, so the name and [x] have a row of their own.
// For a lane, a band with the same look as a lane (only the name in the middle) and a row of tools under it. The content area has them all in a row
function HeadView({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  const name = <span className={styles.name}>{`${t("mines")} ${t(game.level)}`}</span>
  if (game.place === "card")
    return (
      <>
        <div className={styles.head}>
          {name}
          <span className={styles.tools}>
            <EndButton game={game} />
          </span>
        </div>
        <div className={styles.head} data-tools>
          <StatsView game={game} />
          <span className={styles.tools}>
            <HintButton game={game} />
          </span>
        </div>
      </>
    )
  const rest = (
    <>
      <StatsView game={game} />
      <span className={styles.tools}>
        <HintButton game={game} />
        <EndButton game={game} />
      </span>
    </>
  )
  if (game.place === "lane")
    return (
      <>
        <div className={styles.laneHead}>{name}</div>
        <div className={styles.head}>{rest}</div>
      </>
    )
  return (
    <div className={styles.head}>
      {name}
      {rest}
    </div>
  )
}

// The hint row (while asking, when undelivered, the hint that arrived)
function NoteView({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  if (game.status !== "playing") return null
  const line = game.waiting ? (
    t("Asking for a hint")
  ) : game.stopped ? (
    <EmojiText text={t("The hint did not arrive: {reason}", { reason: game.stopped })} />
  ) : game.hint ? (
    <>
      💡{" "}
      <EmojiText
        text={`${game.hint.workroom}: ${t(game.hint.action === "open" ? "Open {x},{y}" : "Flag {x},{y}", { x: String(game.hint.x), y: String(game.hint.y) })}${game.hint.reason ? ` — ${game.hint.reason}` : ""}`}
      />
    </>
  ) : undefined
  return line ? <p className={styles.note}>{line}</p> : null
}

const isClosed = (c: string) => c === HIDDEN || c === FLAG
// An open square with mines around it: pressing it opens the squares around it (the rules refuse it, and nothing happens, unless the flags around it are as many as the number)
const isNumber = (c: string) => c >= "1" && c <= "8"

// The cells of the board. size is the size of one cell (px)
export function MinesBoardView({ game, size }: { game: MinesGame; size: number }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const playing = game.status === "playing"
  const mines = new Set(game.status === "lost" ? game.mines : [])
  const press = (i: number) => perform(MINES_OPEN.id, { x: i % game.w, y: Math.floor(i / game.w) }, { record: game.id })
  const flag = (e: MouseEvent, i: number) => {
    e.preventDefault()
    if (playing && isClosed(game.cells.charAt(i)))
      perform(MINES_FLAG.id, { x: i % game.w, y: Math.floor(i / game.w) }, { record: game.id })
  }
  const hinted = game.hint ? game.hint.y * game.w + game.hint.x : -1
  return (
    <div
      className={styles.board}
      style={{ gridTemplateColumns: `repeat(${game.w}, ${size}px)`, gridAutoRows: `${size}px`, fontSize: size * 0.62 }}
      title={playing ? t("Right-click to flag") : undefined}
    >
      {[...game.cells].map((c, i) => {
        const closed = isClosed(c)
        const shown =
          c === FLAG ? "🚩" : c === BOOM ? "💥" : closed && mines.has(i) ? "💣" : c === "0" || closed ? "" : c
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: a cell is decided by its position
            key={i}
            type="button"
            className={styles.cell}
            data-closed={closed}
            data-n={closed ? undefined : c}
            data-hint={i === hinted ? game.hint?.action : undefined}
            disabled={!playing || !(closed || isNumber(c))}
            onClick={() => c !== FLAG && press(i)}
            onContextMenu={e => flag(e, i)}
          >
            {shown}
          </button>
        )
      })}
    </div>
  )
}

// The 4 birds of the cards that hop on a win (the files of the card suits)
const WIN_BIRDS = ["club-suzume", "heart-inko", "spade-fukurou", "diamond-buncho"]
// Where the bits of confetti start on a win (% of the board) and how late they fall (s)
const CONFETTI = [
  { x: 12, delay: 0.1 },
  { x: 30, delay: 0.5 },
  { x: 48, delay: 0.2 },
  { x: 66, delay: 0.7 },
  { x: 84, delay: 0.3 },
  { x: 22, delay: 0.9 },
  { x: 76, delay: 1 },
]

// The owl of the card suits with its eyes turned to crosses, in a burst (a loss)
function BoomPicture() {
  return (
    <svg className={styles.burst} viewBox="0 0 100 100" aria-hidden>
      <path
        d="M50 2L58 30L86 16L72 42L98 48L72 58L88 86L60 72L56 98L46 74L24 94L28 68L2 74L22 54L2 40L28 38L18 12L42 28Z"
        fill="#ffd966"
        stroke="#e8743b"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="50" r="20" fill="#f3a23c" />
      <g transform="translate(34 34) scale(1.33)">
        <path fill="#202337" d="M2 3Q8 3 12 7Q16 3 22 3L22 14Q22 21 12 23Q2 21 2 14Z" />
        <circle cx="7.5" cy="12" r="4" fill="white" />
        <circle cx="16.5" cy="12" r="4" fill="white" />
        <path stroke="#202337" strokeWidth="1.4" d="M5.5 10L9.5 14M9.5 10L5.5 14M14.5 10L18.5 14M18.5 10L14.5 14" />
        <path fill="white" d="M9 17H15L12 21Z" />
      </g>
    </svg>
  )
}

// The result over the board (won or lost): its size follows the shorter side of the board. Pressing it (not [Again]) hides it until the next result
function ResultView({ game, size, onHide }: { game: MinesGame; size: number; onHide: () => void }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const url = usePluginFileUrl()
  const won = game.status === "won"
  const again = () =>
    perform(
      MINES_START.id,
      {
        place: game.place,
        level: game.level,
        ...(game.helper !== undefined ? { helper: game.helper } : {}),
        w: game.w,
        h: game.h,
        count: game.count,
        seed: Math.floor(Math.random() * 2 ** 31),
      },
      { record: game.id },
    )
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: pressing the picture only hides it; [Again] and the head band's [x] are the buttons
    <div
      className={styles.result}
      data-status={game.status}
      style={{ fontSize: Math.min(32, Math.max(10, Math.round((Math.min(game.w, game.h) * size) / 10))) }}
      onClick={onHide}
    >
      {won ? (
        <>
          {CONFETTI.map((c, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: the bits are fixed
              key={i}
              className={styles.confetti}
              data-n={i % 2}
              style={{ left: `${c.x}%`, animationDelay: `${c.delay}s` }}
            />
          ))}
          <span className={styles.birds}>
            {WIN_BIRDS.map((b, i) => (
              <img
                key={b}
                className={styles.bird}
                src={url(kit.id, `cards/${b}.svg`)}
                alt=""
                style={{ animationDelay: `${i * 0.12}s` }}
              />
            ))}
          </span>
          <span className={styles.title}>{t("Cleared!")}</span>
          {game.endedAt ? (
            <span className={styles.time}>{`⏱ ${clock(Date.parse(game.endedAt) - Date.parse(game.startedAt))}`}</span>
          ) : null}
        </>
      ) : (
        <>
          <span className={styles.smoke} data-side="left" />
          <span className={styles.smoke} data-side="right" />
          <BoomPicture />
          <span className={styles.title}>{t("Boom!")}</span>
        </>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: keeps pressing [Again] from hiding the picture */}
      <span className={styles.again} onClick={e => e.stopPropagation()}>
        <ActionButton primary onClick={again}>
          {t("Again")}
        </ActionButton>
      </span>
    </div>
  )
}

// The board to play, with the result over it when the game is won or lost (shaken once on a loss)
function MinesPlayView({ game, size }: { game: MinesGame; size: number }) {
  // The result hidden by pressing it: kept for that result only (a game started again on the same record shows its own)
  const shown = `${game.id}/${game.startedAt}/${game.status}`
  const [hidden, setHidden] = useState<string>()
  const over = (game.status === "won" || game.status === "lost") && hidden !== shown
  return (
    <div className={styles.play} data-shake={(game.status === "lost" && over) || undefined}>
      <MinesBoardView game={game} size={size} />
      {over ? <ResultView game={game} size={size} onHide={() => setHidden(shown)} /> : null}
    </div>
  )
}

// Picture of the card for choosing the game: the real board drawn small in a fixed layout (opened cells, numbers, flags) (not pressable)
const PICTURE: MinesGame = {
  id: "picture",
  place: "area",
  level: "beginner",
  w: 5,
  h: 5,
  count: 3,
  cells: "..F..1.1..0012.0001.00011",
  seed: 0,
  status: "won",
  startedAt: "",
}
export function MinesPictureView() {
  return (
    <div aria-hidden inert>
      <MinesBoardView game={PICTURE} size={12} />
    </div>
  )
}

// The size of one cell for the beginner card and the intermediate frame (the start dialog makes the board size fit this size)
export const CARD_CELL = 16
export const LANE_CELL = 16
export const AREA_CELL = 22

// Beginner: the card at the head of the working lane of the top board
function MinesCardView({ project, lane, top }: { project: string; lane: string; top: boolean }) {
  const game = useMinesOn("card")
  const projects = useRecords("@matomezu/taskboard:project", { where: [] })
  if (!game || !top || projects.find(p => p.id === project)?.workingLane !== lane) return null
  return (
    <div className={styles.card}>
      <HeadView game={game} />
      <MinesPlayView game={game} size={CARD_CELL} />
      <NoteView game={game} />
    </div>
  )
}

// Intermediate: a frame with the same width and look as a lane, to the right of the lanes of the top board
function MinesLaneView({ top }: { project: string; top: boolean }) {
  const game = useMinesOn("lane")
  if (!game || !top) return null
  return (
    <div className={styles.lane}>
      <div className={styles.laneBody}>
        <HeadView game={game} />
        <MinesPlayView game={game} size={LANE_CELL} />
        <NoteView game={game} />
      </div>
    </div>
  )
}

// Expert: the board in the content area (the game pack screen draws it)
export function MinesAreaView({ game }: { game: MinesGame }) {
  return (
    <div className={styles.area}>
      <HeadView game={game} />
      <MinesPlayView game={game} size={AREA_CELL} />
      <NoteView game={game} />
    </div>
  )
}

export const MINES_CARD = defineWidget({
  id: kit.name("mines-card"),
  slots: ["@matomezu/taskboard:lane-frames"],
  place: "@matomezu/taskboard:lane-frames",
  view: MinesCardView,
})

export const MINES_LANE = defineWidget({
  id: kit.name("mines-lane"),
  slots: ["@matomezu/taskboard:plugin-frames"],
  place: "@matomezu/taskboard:plugin-frames",
  view: MinesLaneView,
})

// Mines views (the root ui.ts joins them with the other games and ties them)
export const MINES_UI = { widgets: [MINES_CARD, MINES_LANE] }

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:mines-card": typeof MINES_CARD
    "@umaxyon/minigames:mines-lane": typeof MINES_LANE
  }
}
