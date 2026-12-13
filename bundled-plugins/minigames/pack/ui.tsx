// Views of the game pack: [Game pack] on the user panel (pressing it opens the choosing dialog without changing the screen), and the game pack screen in the content area.
// The screen draws the most recently started of the games played in the content area (reversi, mines expert, klondike). If the screen is reached by a key or Back with no game, it opens the choosing dialog.
// The dialog chooses a game, then the difficulty for mines (where it goes), or the number of cards to turn for klondike, and the AI to ask hints of, and starts. Beginner and intermediate do not change the content area until started, then show the task board.
// If pressed while beginner or intermediate is being played on the task board, it does not open the dialog but shows the task board and its board.
// On start, finished boards of the same place (for klondike, the previous table) are ended quietly, and if one is still being played, it asks first whether to end it and start
import { NO_OCCUPANT } from "matomezu"
import type { PluginStateId, ScreenId, WidgetId } from "matomezu/catalog"
import {
  ActionButton,
  Dialog,
  type DialogProps,
  defineWidget,
  Panel,
  RowChoices,
  useActions,
  useContentAreaShown,
  useMessages,
  useSetPluginStateById,
  useShowControlCenter,
  useWorkroomRows,
} from "matomezu/ui"
import { useEffect, useState } from "react"
import { kit } from "../kit"
import { KLONDIKE_END, KLONDIKE_START } from "../klondike"
import { KlondikeAreaView, KlondikePictureView, useKlondike, useKlondikeLeft } from "../klondike/ui"
import { MINES_END, MINES_START } from "../mines"
import { type Level, minesFor } from "../mines/game/rules"
import { AREA_CELL, CARD_CELL, LANE_CELL, MinesAreaView, MinesPictureView, useMinesLeft, useMinesOn } from "../mines/ui"
import { START_DIALOG } from "../reversi"
import { ReversiAreaView, ReversiFooterView, ReversiPictureView, useCurrentGame } from "../reversi/ui"
import { CHOOSE_DIALOG } from "."
import styles from "./ui.module.css"

const AREA_ID = kit.name("minigames-area")
const PROJECTS_AREA = "@matomezu/control-center:projects-area" satisfies WidgetId
const CONTENT_AREA = "@matomezu/control-center:content-area" satisfies PluginStateId
const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen" satisfies ScreenId

// Bring the control center to the front and set the content area to area
function useShowArea(): (area: string) => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return area => {
    setById(CONTENT_AREA, area, { screenDef: CONTROL_CENTER_SCREEN })
    showCenter()
  }
}

// The game to show on the game pack screen: the most recently started of the games played in the content area
function useAreaGame(): "reversi" | "mines" | "klondike" | undefined {
  const games = [
    { game: "reversi" as const, startedAt: useCurrentGame()?.startedAt },
    { game: "mines" as const, startedAt: useMinesOn("area")?.startedAt },
    { game: "klondike" as const, startedAt: useKlondike()?.startedAt },
  ].flatMap(g => (g.startedAt === undefined ? [] : [{ game: g.game, startedAt: g.startedAt }]))
  games.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1))
  return games[0]?.game
}

function PackAreaView() {
  const t = useMessages(kit)
  const game = useAreaGame()
  const mines = useMinesOn("area")
  const klondike = useKlondike()
  const shown = useContentAreaShown()
  const { openDialog } = useActions()
  // biome-ignore lint/correctness/useExhaustiveDependencies: look only when the screen appears and when the game goes away
  useEffect(() => {
    if (shown && game === undefined) openDialog(CHOOSE_DIALOG.id)
  }, [shown, game === undefined])
  if (game === "reversi") return <ReversiAreaView />
  if (game === "klondike" && klondike)
    return (
      <Panel recess className={styles.frame}>
        <KlondikeAreaView game={klondike} />
      </Panel>
    )
  return (
    <Panel recess className={styles.frame}>
      {game === "mines" && mines ? (
        <MinesAreaView game={mines} />
      ) : (
        <span className={styles.empty}>{t("Press the Game pack button to choose a game")}</span>
      )}
    </Panel>
  )
}

// Footer frame: while reversi, the reversi footer (players and turn). Other games show it at the head of the board, so nothing here
function PackFooterView() {
  return useAreaGame() === "reversi" ? <ReversiFooterView /> : null
}

// Picture of the difficulty card: a small figure of where it goes (card, lane, content area)
function PlacePicture({ level }: { level: Level }) {
  const lane = (x: number) => <rect x={x} y="6" width="16" height="44" rx="2" fill="#e7ebf0" stroke="#b8c0ca" />
  return (
    <svg width={96} height={56} viewBox="0 0 96 56" aria-hidden>
      {level === "expert" ? (
        <rect x="4" y="4" width="88" height="48" rx="3" fill="#dfe7f0" stroke="#c33" strokeWidth="2" />
      ) : (
        <>
          {lane(4)}
          {lane(24)}
          {lane(44)}
          {level === "beginner" ? (
            <rect x="26" y="10" width="12" height="12" rx="1" fill="#dfe7f0" stroke="#c33" strokeWidth="1.5" />
          ) : (
            <rect x="64" y="6" width="16" height="44" rx="2" fill="#dfe7f0" stroke="#c33" strokeWidth="1.5" />
          )}
        </>
      )}
    </svg>
  )
}

const LEVELS: readonly Level[] = ["beginner", "intermediate", "expert"]
const NO_HELPER = "none"

// Board size of difficulty level: the count that fits the place (beginner is the card's width, intermediate is the lane's width and tall, expert is the content area's size)
function boardFor(level: Level): { w: number; h: number } {
  if (level === "beginner") return { w: Math.floor(208 / CARD_CELL), h: Math.floor(208 / CARD_CELL) }
  if (level === "intermediate")
    return {
      w: Math.floor(208 / LANE_CELL),
      h: Math.max(10, Math.min(40, Math.floor((window.innerHeight - 330) / LANE_CELL))),
    }
  const fit = (room: number, max: number) => Math.max(5, Math.min(max, Math.floor(room / AREA_CELL)))
  return { w: fit(window.innerWidth - 380, 60), h: fit(window.innerHeight - 300, 40) }
}

// Choice of the AI to ask hints of (the workrooms with an AI, and "No hints". At first, the first workroom with an AI)
function useHelper(): [string, (v: string) => void] {
  const rooms = useWorkroomRows().flatMap(r => (r.participant === NO_OCCUPANT ? [] : [r.room.name]))
  return useState(rooms[0] ?? NO_HELPER)
}

function HelperView({ helper, setHelper }: { helper: string; setHelper: (v: string) => void }) {
  const t = useMessages(kit)
  const rooms = useWorkroomRows().flatMap(r => (r.participant === NO_OCCUPANT ? [] : [r.room.name]))
  return (
    <div className={styles.helper}>
      <span>{t("Ask hints of")}</span>
      <RowChoices
        label={t("Ask hints of")}
        options={[...rooms.map(r => ({ value: r, label: r })), { value: NO_HELPER, label: t("No hints") }]}
        value={helper}
        onChange={setHelper}
      />
    </div>
  )
}

// Clean-up before starting: of the previous boards, finished ones (won or lost) are ended quietly. If one is still being played, ask first whether to end it and start (while asking)
type Left = { id: string; status: string }
function useStartOver(end: (id: string) => void) {
  const [asking, setAsking] = useState<{ left: readonly Left[]; begin: () => void } | undefined>(undefined)
  const endAll = (left: readonly Left[]) => {
    for (const g of left) end(g.id)
  }
  const startOver = (left: readonly Left[], begin: () => void) => {
    if (left.some(g => g.status === "playing")) return setAsking({ left, begin })
    endAll(left)
    begin()
  }
  const confirm = () => {
    if (!asking) return
    endAll(asking.left)
    asking.begin()
  }
  return { asking: asking !== undefined, startOver, confirm, cancel: () => setAsking(undefined) }
}

// The question when a board is being played: [End it and start] and [Back]
function StartOverView({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const t = useMessages(kit)
  return (
    <>
      <p className={styles.step}>{t("A game is still being played. End it and start a new one?")}</p>
      <div className={styles.buttons}>
        <ActionButton primary onClick={onConfirm}>
          {t("End it and start")}
        </ActionButton>
        <ActionButton onClick={onCancel}>{t("Back")}</ActionButton>
      </div>
    </>
  )
}

// Place for each difficulty: beginner is a card of the task board, intermediate is a lane, expert is the content area
const placeOf = (level: Level) => (level === "beginner" ? "card" : level === "intermediate" ? "lane" : "area")

function MinesStepView({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const showArea = useShowArea()
  const [helper, setHelper] = useHelper()
  const where: Record<Level, string> = {
    beginner: t("On a card of the task board"),
    intermediate: t("In a lane of the task board"),
    expert: t("Here, on the whole content area"),
  }
  const left = { card: useMinesLeft("card"), lane: useMinesLeft("lane"), area: useMinesLeft("area") }
  const over = useStartOver(id => perform(MINES_END.id, {}, { record: id }))
  if (over.asking) return <StartOverView onConfirm={over.confirm} onCancel={over.cancel} />
  const start = (level: Level) => over.startOver(left[placeOf(level)], () => begin(level))
  const begin = (level: Level) => {
    const { w, h } = boardFor(level)
    const place = placeOf(level)
    onClose()
    perform(MINES_START.id, {
      place,
      level,
      w,
      h,
      count: minesFor(level, w, h),
      seed: Math.floor(Math.random() * 2 ** 31),
      ...(helper !== NO_HELPER ? { helper } : {}),
    })
    showArea(place === "area" ? AREA_ID : PROJECTS_AREA)
  }
  return (
    <>
      <p className={styles.step}>{t("Choose how hard")}</p>
      <div className={styles.levels}>
        {LEVELS.map(level => {
          const { w, h } = boardFor(level)
          return (
            <div key={level} className={styles.level}>
              <PlacePicture level={level} />
              <strong>
                {t("{level} {w}×{h}, {n} mines", {
                  level: t(level),
                  w: String(w),
                  h: String(h),
                  n: String(minesFor(level, w, h)),
                })}
              </strong>
              <span className={styles.where}>{where[level]}</span>
              <ActionButton primary onClick={() => start(level)}>
                {t("Begin")}
              </ActionButton>
            </div>
          )
        })}
      </div>
      <HelperView helper={helper} setHelper={setHelper} />
      <div className={styles.buttons}>
        <ActionButton onClick={onBack}>{t("Back")}</ActionButton>
      </div>
    </>
  )
}

// Klondike step: the card for the number of cards to turn (1 or 3) and the AI to ask hints of. After starting, it shows on the game pack screen
function KlondikeStepView({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const showArea = useShowArea()
  const [helper, setHelper] = useHelper()
  const left = useKlondikeLeft()
  const over = useStartOver(id => perform(KLONDIKE_END.id, {}, { record: id }))
  if (over.asking) return <StartOverView onConfirm={over.confirm} onCancel={over.cancel} />
  const start = (draw: 1 | 3) => over.startOver(left, () => begin(draw))
  const begin = (draw: 1 | 3) => {
    onClose()
    perform(KLONDIKE_START.id, {
      draw,
      seed: Math.floor(Math.random() * 2 ** 31),
      ...(helper !== NO_HELPER ? { helper } : {}),
    })
    showArea(AREA_ID)
  }
  return (
    <>
      <p className={styles.step}>{t("Choose how many to turn")}</p>
      <div className={styles.levels}>
        {([1, 3] as const).map(draw => (
          <div key={draw} className={styles.level}>
            <strong>{t(draw === 1 ? "Draw one" : "Draw three")}</strong>
            <span className={styles.where}>{t(draw === 1 ? "Easier" : "Harder")}</span>
            <ActionButton primary onClick={() => start(draw)}>
              {t("Begin")}
            </ActionButton>
          </div>
        ))}
      </div>
      <HelperView helper={helper} setHelper={setHelper} />
      <div className={styles.buttons}>
        <ActionButton onClick={onBack}>{t("Back")}</ActionButton>
      </div>
    </>
  )
}

function ChooseDialogView({ onClose }: DialogProps<undefined>) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const showArea = useShowArea()
  const card = useMinesOn("card")
  const lane = useMinesOn("lane")
  const onBoard = [card, lane].find(g => g?.status === "playing")
  const [step, setStep] = useState<"games" | "mines" | "klondike">("games")
  // If beginner or intermediate is being played on the task board, show the task board without choosing
  // biome-ignore lint/correctness/useExhaustiveDependencies: look only when opened
  useEffect(() => {
    if (!onBoard) return
    onClose()
    showArea(PROJECTS_AREA)
  }, [])
  if (onBoard) return null
  const reversi = () => {
    onClose()
    showArea(AREA_ID)
    openDialog(START_DIALOG.id, {})
  }
  return (
    <Dialog title={t("Choose a game")} width={560} onClose={onClose}>
      {step === "games" ? (
        <div className={styles.games}>
          <button type="button" className={styles.game} onClick={reversi}>
            <ReversiPictureView />
            <span>{t("reversi")}</span>
          </button>
          <button type="button" className={styles.game} onClick={() => setStep("mines")}>
            <MinesPictureView />
            <span>{t("mines")}</span>
          </button>
          <button type="button" className={styles.game} onClick={() => setStep("klondike")}>
            <KlondikePictureView />
            <span>{t("klondike")}</span>
          </button>
        </div>
      ) : step === "mines" ? (
        <MinesStepView onBack={() => setStep("games")} onClose={onClose} />
      ) : (
        <KlondikeStepView onBack={() => setStep("games")} onClose={onClose} />
      )}
    </Dialog>
  )
}

// Icon of the user panel button: dice
const PackIcon = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
    <rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" strokeWidth={1.8} />
    <circle cx="8.5" cy="8.5" r="1.6" fill="currentColor" />
    <circle cx="15.5" cy="15.5" r="1.6" fill="currentColor" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
  </svg>
)

export const PACK_FOOTER = defineWidget({
  id: kit.name("minigames-footer"),
  slots: ["@matomezu/control-center:footer-frames"],
  place: "@matomezu/control-center:footer-frames",
  view: PackFooterView,
})

export const PACK_AREA = defineWidget({
  id: AREA_ID,
  slots: ["@matomezu/control-center:content-areas"],
  place: "@matomezu/control-center:content-areas",
  "@matomezu/control-center:content-area-tile": {
    title: kit.message("Game pack"),
    icon: <PackIcon />,
    footer: PACK_FOOTER.id,
    dialog: CHOOSE_DIALOG.id,
  },
  view: PackAreaView,
})

// Views of the game pack (the root ui.ts joins them with the other games and ties them)
export const PACK_UI = { widgets: [PACK_AREA, PACK_FOOTER], dialogViews: { [CHOOSE_DIALOG.id]: ChooseDialogView } }

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:minigames-area": typeof PACK_AREA
    "@umaxyon/minigames:minigames-footer": typeof PACK_FOOTER
  }
}
