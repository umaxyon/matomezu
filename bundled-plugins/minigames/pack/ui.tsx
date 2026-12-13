// ゲームパックの見た目: 利用者パネルの［ゲームパック］（押すと画面を替えずに選ぶダイアログを開く）と、コンテンツエリアのゲームパックの画面。
// 画面は、コンテンツエリアで遊ぶゲーム（リバーシ・地雷さがしの上級・クロンダイク）のうち、いちばん新しく始めた物を描く。ゲームが無いままキーや戻るで画面に来たら、選ぶダイアログを開く。
// ダイアログは、ゲームを選び、地雷さがしなら難しさ（出す場所）、クロンダイクならめくる枚数と、ヒントを頼む AI を選んで始める。初級・中級は、始めるまでコンテンツエリアを替えず、始めたらタスクボードを出す。
// タスクボードで初級・中級を打っている間に押したら、ダイアログは開かず、タスクボードを出してその盤を見せる。
// 始めるとき、同じ置き場の前の盤（クロンダイクは前の卓）のうち終わった物は黙って終え、打っている途中の物があれば終えて始めるかを先に聞く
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
import { KlondikeAreaView, useKlondike, useKlondikeLeft } from "../klondike/ui"
import { MINES_END, MINES_START } from "../mines"
import { type Level, minesFor } from "../mines/game/rules"
import { AREA_CELL, CARD_CELL, LANE_CELL, MinesAreaView, useMinesLeft, useMinesOn } from "../mines/ui"
import { START_DIALOG } from "../reversi"
import { ReversiAreaView, ReversiFooterView, useCurrentGame } from "../reversi/ui"
import { CHOOSE_DIALOG } from "."
import styles from "./ui.module.css"

const AREA_ID = kit.name("minigames-area")
const PROJECTS_AREA = "@matomezu/control-center:projects-area" satisfies WidgetId
const CONTENT_AREA = "@matomezu/control-center:content-area" satisfies PluginStateId
const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen" satisfies ScreenId

// コントロールセンターを前に出し、コンテンツエリアを area にする
function useShowArea(): (area: string) => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return area => {
    setById(CONTENT_AREA, area, { screenDef: CONTROL_CENTER_SCREEN })
    showCenter()
  }
}

// ゲームパックの画面に出すゲーム: コンテンツエリアで遊ぶ物のうち、いちばん新しく始めた物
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面が出たときと、ゲームが無くなったときだけ見る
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

// フッタフレーム: リバーシの間はリバーシのフッタ（選手と手番）。ほかのゲームは盤の頭に出すので何も出さない
function PackFooterView() {
  return useAreaGame() === "reversi" ? <ReversiFooterView /> : null
}

// ゲームを選ぶ札の絵（小さな盤の絵）
const ReversiPicture = () => (
  <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    <rect width="64" height="64" rx="6" fill="#2f7d4a" />
    <path d="M16 0V64M32 0V64M48 0V64M0 16H64M0 32H64M0 48H64" stroke="#1d5532" strokeWidth="1" />
    <circle cx="24" cy="24" r="6" fill="#111" />
    <circle cx="40" cy="40" r="6" fill="#111" />
    <circle cx="40" cy="24" r="6" fill="#f5f5f5" />
    <circle cx="24" cy="40" r="6" fill="#f5f5f5" />
  </svg>
)
const MinesPicture = () => (
  <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    <rect width="64" height="64" rx="6" fill="#c9d3df" />
    <path d="M16 0V64M32 0V64M48 0V64M0 16H64M0 32H64M0 48H64" stroke="#8a99ab" strokeWidth="1" />
    <rect x="0" y="32" width="32" height="32" fill="#eef2f6" />
    <text x="8" y="45" fontSize="11" fontWeight="700" fill="#2b6cd6">
      1
    </text>
    <text x="24" y="45" fontSize="11" fontWeight="700" fill="#2f8a3a">
      2
    </text>
    <text x="38" y="28" fontSize="12">
      🚩
    </text>
  </svg>
)

const KlondikePicture = () => (
  <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    <rect x="6" y="10" width="26" height="36" rx="3" fill="#17294c" stroke="#f2c56b" transform="rotate(-10 19 28)" />
    <rect x="22" y="14" width="26" height="36" rx="3" fill="#fff" stroke="#8a8f9c" />
    <text x="26" y="26" fontSize="10" fontWeight="bold" fill="#c12542">
      A
    </text>
    <circle cx="35" cy="36" r="6" fill="#c12542" />
    <rect x="34" y="18" width="26" height="36" rx="3" fill="#fff" stroke="#8a8f9c" transform="rotate(10 47 36)" />
    <text x="40" y="30" fontSize="10" fontWeight="bold" fill="#202337" transform="rotate(10 47 36)">
      K
    </text>
  </svg>
)

// 難しさの札の絵: どこに出すかの小さな図（カード・レーン・コンテンツエリア）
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

// 難しさ level の盤の大きさ: 出す場所に入る数（初級はカードの幅、中級はレーンの幅で縦長、上級はコンテンツエリアの広さ）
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

// ヒントを頼む AI の選び（AI のいるワークルームと「頼まない」。最初は AI のいる最初のワークルーム）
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

// 始める前の片付け: 前の盤のうち、終わった物（勝った・負けた）は黙って終える。打っている途中の物があれば、終えて始めるかを先に聞く（asking の間）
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

// 打っている途中の盤があるときの問い:［終えて始める］と［戻る］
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

// 難しさごとの置き場: 初級はタスクボードのカード、中級はレーン、上級はコンテンツエリア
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
              <strong>{`${t(level)} ${w}×${h}・💣 ${minesFor(level, w, h)}`}</strong>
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

// クロンダイクの段: めくる枚数（1 枚・3 枚）の札とヒントを頼む AI。始めたらゲームパックの画面に出す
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
  // タスクボードで初級・中級を打っていれば、選ばずにタスクボードを出す
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたときだけ見る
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
            <ReversiPicture />
            <span>{t("reversi")}</span>
          </button>
          <button type="button" className={styles.game} onClick={() => setStep("mines")}>
            <MinesPicture />
            <span>{t("mines")}</span>
          </button>
          <button type="button" className={styles.game} onClick={() => setStep("klondike")}>
            <KlondikePicture />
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

// 利用者パネルのボタンの絵: さいころ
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

// ゲームパックの見た目（根の ui.ts がほかのゲームと合わせて結ぶ）
export const PACK_UI = { widgets: [PACK_AREA, PACK_FOOTER], dialogViews: { [CHOOSE_DIALOG.id]: ChooseDialogView } }

declare module "matomezu/catalog" {
  interface WidgetTable {
    "@umaxyon/minigames:minigames-area": typeof PACK_AREA
    "@umaxyon/minigames:minigames-footer": typeof PACK_FOOTER
  }
}
