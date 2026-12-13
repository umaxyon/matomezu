// ゲームパックの見た目: 利用者パネルの［ゲームパック］（押すと画面を替えずに選ぶダイアログを開く）と、コンテンツエリアのゲームパックの画面。
// 画面は、コンテンツエリアで遊ぶゲーム（リバーシ・地雷さがしの上級）のうち、いちばん新しく始めた物を描く。ゲームが無いままキーや戻るで画面に来たら、選ぶダイアログを開く。
// ダイアログは、ゲームを選び、地雷さがしなら難しさ（出す場所）とヒントを頼む AI を選んで始める。初級・中級は、始めるまでコンテンツエリアを替えず、始めたらタスクボードを出す。
// タスクボードで初級・中級が動いている間に押したら、ダイアログは開かず、タスクボードを出してその盤を見せる
import { NO_OCCUPANT } from "matomezu"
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
import { MINES_START } from "../mines"
import { type Level, minesFor } from "../mines/game/rules"
import { AREA_CELL, CARD_CELL, LANE_CELL, MinesAreaView, useMinesOn } from "../mines/ui"
import { START_DIALOG } from "../reversi"
import { ReversiAreaView, ReversiFooterView, useCurrentGame } from "../reversi/ui"
import { CHOOSE_DIALOG } from "."
import styles from "./ui.module.css"

const AREA_ID = kit.name("minigames-area")
const PROJECTS_AREA = "@matomezu/control-center:projects-area"

// コントロールセンターを前に出し、コンテンツエリアを area にする
function useShowArea(): (area: string) => void {
  const setById = useSetPluginStateById()
  const showCenter = useShowControlCenter()
  return area => {
    setById("@matomezu/control-center:content-area", area, { screenDef: "@matomezu/control-center:screen" })
    showCenter()
  }
}

// ゲームパックの画面に出すゲーム: コンテンツエリアで遊ぶ物のうち、いちばん新しく始めた物
function useAreaGame() {
  const reversi = useCurrentGame()
  const mines = useMinesOn("area")
  if (reversi && mines) return reversi.startedAt > mines.startedAt ? "reversi" : "mines"
  return reversi ? "reversi" : mines ? "mines" : undefined
}

function PackAreaView() {
  const t = useMessages(kit)
  const game = useAreaGame()
  const mines = useMinesOn("area")
  const shown = useContentAreaShown()
  const { openDialog } = useActions()
  // biome-ignore lint/correctness/useExhaustiveDependencies: 画面が出たときと、ゲームが無くなったときだけ見る
  useEffect(() => {
    if (shown && game === undefined) openDialog(CHOOSE_DIALOG.id)
  }, [shown, game === undefined])
  if (game === "reversi") return <ReversiAreaView />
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

function MinesStepView({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const showArea = useShowArea()
  const rooms = useWorkroomRows().flatMap(r => (r.participant === NO_OCCUPANT ? [] : [r.room.name]))
  const [helper, setHelper] = useState(rooms[0] ?? NO_HELPER)
  const where: Record<Level, string> = {
    beginner: t("On a card of the task board"),
    intermediate: t("In a lane of the task board"),
    expert: t("Here, on the whole content area"),
  }
  const start = (level: Level) => {
    const { w, h } = boardFor(level)
    const place = level === "beginner" ? "card" : level === "intermediate" ? "lane" : "area"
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
      <div className={styles.helper}>
        <span>{t("Ask hints of")}</span>
        <RowChoices
          label={t("Ask hints of")}
          options={[...rooms.map(r => ({ value: r, label: r })), { value: NO_HELPER, label: t("No hints") }]}
          value={helper}
          onChange={setHelper}
        />
      </div>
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
  const onBoard = card ?? lane
  const [step, setStep] = useState<"games" | "mines">("games")
  // タスクボードで初級・中級が動いていれば、選ばずにタスクボードを出す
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
        </div>
      ) : (
        <MinesStepView onBack={() => setStep("games")} onClose={onClose} />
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
