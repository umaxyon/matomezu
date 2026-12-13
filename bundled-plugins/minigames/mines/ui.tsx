// 地雷さがしの見た目: 盤（クリックで開ける・右クリックで旗。AI のヒントのマスに印と理由）と頭の帯（難しさ・残りの地雷・時間・［ヒント］・［×］）。
// 初級はタスクボードの一番上のボードの、最初の作業中のレーンの先頭にカードで（スロット lane-frames）、中級はそのボードのレーンの右に、レーンと同じ幅と見た目の枠で（スロット plugin-frames）、
// 上級はコンテンツエリアに出す（ゲームパックの画面が MinesAreaView を描く）

import { ActionButton, defineWidget, useActions, useMessages, useRecords } from "matomezu/ui"
import type { MouseEvent } from "react"
import { clock, useTick } from "../common/clock"
import { kit } from "../kit"
import { MINES_END, MINES_FLAG, MINES_GAME, MINES_HINT_ASK, MINES_OPEN, type MinesGame } from "."
import { BOOM, FLAG, HIDDEN, minesLeft } from "./game/rules"
import styles from "./ui.module.css"

type Place = MinesGame["place"]

// 出す場所 place の、閉じていない盤（終わった盤も、［×］で閉じるまで出す）
export function useMinesOn(place: Place): MinesGame | undefined {
  return useMinesLeft(place)[0]
}

// 置き場 place の、終えていない盤（新しい順）
export function useMinesLeft(place: Place): readonly MinesGame[] {
  const games = useRecords(MINES_GAME.id, {
    where: [],
    order: { key: "startedAt", dir: "desc" },
    limit: 20,
  }) as readonly MinesGame[]
  return games.filter(g => g.place === place && g.status !== "ended")
}

// 頭の帯: 難しさ・残りの地雷・時間・［ヒント］・［×］。lane は、レーンと同じ見た目の帯（名前だけを真ん中に）と、その下の道具の行にする
function HeadView({ game, lane = false }: { game: MinesGame; lane?: boolean }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const now = useTick(game.status === "playing")
  const left = minesLeft({ w: game.w, h: game.h, count: game.count, cells: game.cells })
  const until = game.endedAt ? Date.parse(game.endedAt) : now
  const name = <span className={styles.name}>{`${t("mines")} ${t(game.level)}`}</span>
  const rest = (
    <>
      <span className={styles.stat} title={t("Mines left")}>{`💣 ${left}`}</span>
      <span className={styles.stat} title={t("Time")}>{`⏱ ${clock(until - Date.parse(game.startedAt))}`}</span>
      <span className={styles.tools}>
        {game.helper && game.status === "playing" ? (
          <ActionButton
            disabled={game.waiting !== undefined}
            onClick={() => perform(MINES_HINT_ASK.id, { workroom: game.helper ?? "" }, { record: game.id })}
          >
            {t("Hint")}
          </ActionButton>
        ) : null}
        <button
          type="button"
          className={styles.close}
          aria-label={t("End this game")}
          title={t("End this game")}
          onClick={() => perform(MINES_END.id, {}, { record: game.id })}
        >
          ×
        </button>
      </span>
    </>
  )
  if (lane)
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

// ヒントの行（頼んでいる間・届かなかった時・届いたヒント）と、勝ち負けの行
function NoteView({ game }: { game: MinesGame }) {
  const t = useMessages(kit)
  const line =
    game.status === "won"
      ? t("Cleared!")
      : game.status === "lost"
        ? t("Boom!")
        : game.waiting
          ? t("Asking for a hint")
          : game.stopped
            ? t("The hint did not arrive: {reason}", { reason: game.stopped })
            : game.hint
              ? `💡 ${game.hint.workroom}: ${t(game.hint.action === "open" ? "Open {x},{y}" : "Flag {x},{y}", { x: String(game.hint.x), y: String(game.hint.y) })}${game.hint.reason ? ` — ${game.hint.reason}` : ""}`
              : undefined
  return line ? (
    <p className={styles.note} data-status={game.status}>
      {line}
    </p>
  ) : null
}

// 盤のマス目。size はマス 1 つの大きさ（px）
export function MinesBoardView({ game, size }: { game: MinesGame; size: number }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const playing = game.status === "playing"
  const mines = new Set(game.status === "lost" ? game.mines : [])
  const press = (i: number) => perform(MINES_OPEN.id, { x: i % game.w, y: Math.floor(i / game.w) }, { record: game.id })
  const flag = (e: MouseEvent, i: number) => {
    e.preventDefault()
    if (playing) perform(MINES_FLAG.id, { x: i % game.w, y: Math.floor(i / game.w) }, { record: game.id })
  }
  const hinted = game.hint ? game.hint.y * game.w + game.hint.x : -1
  return (
    <div
      className={styles.board}
      style={{ gridTemplateColumns: `repeat(${game.w}, ${size}px)`, gridAutoRows: `${size}px`, fontSize: size * 0.62 }}
      title={playing ? t("Right-click to flag") : undefined}
    >
      {[...game.cells].map((c, i) => {
        const closed = c === HIDDEN || c === FLAG
        const shown =
          c === FLAG ? "🚩" : c === BOOM ? "💥" : closed && mines.has(i) ? "💣" : c === "0" || closed ? "" : c
        return (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: マスは位置で決まる
            key={i}
            type="button"
            className={styles.cell}
            data-closed={closed}
            data-n={closed ? undefined : c}
            data-hint={i === hinted ? game.hint?.action : undefined}
            disabled={!playing || !closed}
            onClick={() => c === HIDDEN && press(i)}
            onContextMenu={e => flag(e, i)}
          >
            {shown}
          </button>
        )
      })}
    </div>
  )
}

// ゲームを選ぶ札の絵: 本物の盤を、決まった並び（開いた所・数・旗）で小さく描く（押せない）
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

// 初級のカードと中級の枠のマス 1 つの大きさ（盤の大きさは、始めるダイアログがこの大きさで入る数にする）
export const CARD_CELL = 16
export const LANE_CELL = 16
export const AREA_CELL = 22

// 初級: 一番上のボードの、最初の作業中のレーンの先頭に置くカード
function MinesCardView({ project, lane, top }: { project: string; lane: string; top: boolean }) {
  const game = useMinesOn("card")
  const projects = useRecords("@matomezu/taskboard:project", { where: [] })
  const first = projects.find(p => p.id === project)?.lanes.find(l => l.kind === "lane" && l.working === true)
  if (!game || !top || first?.kind !== "lane" || first.id !== lane) return null
  return (
    <div className={styles.card}>
      <HeadView game={game} />
      <MinesBoardView game={game} size={CARD_CELL} />
      <NoteView game={game} />
    </div>
  )
}

// 中級: 一番上のボードのレーンの右に、レーンと同じ幅と見た目の枠
function MinesLaneView({ top }: { project: string; top: boolean }) {
  const game = useMinesOn("lane")
  if (!game || !top) return null
  return (
    <div className={styles.lane}>
      <div className={styles.laneBody}>
        <HeadView game={game} lane />
        <MinesBoardView game={game} size={LANE_CELL} />
        <NoteView game={game} />
      </div>
    </div>
  )
}

// 上級: コンテンツエリアの盤（ゲームパックの画面が描く）
export function MinesAreaView({ game }: { game: MinesGame }) {
  return (
    <div className={styles.area}>
      <HeadView game={game} />
      <MinesBoardView game={game} size={AREA_CELL} />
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

// 地雷さがしの見た目（根の ui.ts がほかのゲームと合わせて結ぶ）
export const MINES_UI = { widgets: [MINES_CARD, MINES_LANE] }

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:mines-card": typeof MINES_CARD
    "@umaxyon/minigames:mines-lane": typeof MINES_LANE
  }
}
