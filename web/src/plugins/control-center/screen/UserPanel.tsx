// 左の列の最上段: 題（全体設定の歯車）・あなたとその横の道具の切り替え（プロジェクトの画面の間だけ）・コンテンツエリアの画面のボタン（スロット content-areas の並び。郵便箱・書庫・プロジェクトなど）と横断検索のボタン。画面のボタンはコンテンツエリアをその画面に替え、全体設定は設定画面を開く。
// 新しい版（matomezu の、または同梱プラグインの）があれば、題の左の巣箱が金色と元の色を行き来し、押すと設定画面の「更新」を開く
import { type ReactNode, useCallback, useRef } from "react"
import type { WidgetId } from "../../../plugin-api"
import { type CommandId, type DialogTaking, type MessageKey, NO_NAME } from "../../../plugin-api"
import {
  PluginViewBoundary,
  useActions,
  useCommand,
  useMessages,
  useReadPluginState,
  useSetPluginState,
  useT,
  useUiCatalog,
} from "../../../plugin-api/ui"
import { SCREEN_TOGGLE } from "../../base"
import {
  AvatarView,
  Band,
  GearIcon,
  HelpIcon,
  IconButton,
  NO_LEFT_SIDE_PANEL,
  NO_UPDATE_STATUS,
  Panel,
  putForLandmark,
  Tip,
  ToolSwitch,
  useAvatar,
  useBundledNewer,
  useCloseLeftSidePanel,
  useLandmarkPrepare,
  useLandmarkRef,
  useLeftSidePanel,
  useOpenLeftSidePanel,
  useOpenSettings,
  useUpdateStatus,
  useUserName,
  useWideSearchPanel,
  YouOrVisitor,
} from "../../base/ui"
import { CONTENT_AREA } from "../control-center"
import { SearchIcon } from "../icons"
import { kit } from "../kit"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "../slots"
import {
  AREA_TILES_LANDMARK,
  CONTENT_AREA_LANDMARK,
  LIBRARY_BUTTON_LANDMARK,
  MAILBOX_BUTTON_LANDMARK,
  PROJECTS_BUTTON_LANDMARK,
  TITLE_TOOLS_LANDMARK,
  USAGE_TOURS_LANDMARK,
  WIDE_SEARCH_LANDMARK,
} from "../usage-tour"
import styles from "./UserPanel.module.css"

// base のランドマーク: 開いている左サイドパネル（横断検索のボタンが出す物）
const LEFT_SIDE_PANEL_LANDMARK_ID = "@matomezu/base:left-side-panel"

// 設定画面の「更新」の設定カテゴリの id
const UPDATE_CATEGORY = "@matomezu/base:settings-update" satisfies WidgetId

// landmark はボタンに付けるランドマークの名前、prepare はその準備（無ければ付けない）
type Tile = {
  label: string
  icon: ReactNode
  onClick: () => void
  pressed: boolean
  command?: CommandId
  landmark?: string
  prepare?: () => () => void
  shows?: string // 準備が出す物のランドマーク（ツアーは、ボタンと一緒に抜いて見せる）
}

// コントロールセンターが置く画面のボタンのランドマーク（画面のウィジェットの id ごと）
const AREA_LANDMARKS = new Map<string, string>([
  [PROJECTS_AREA, PROJECTS_BUTTON_LANDMARK.id],
  [MAILBOX_AREA, MAILBOX_BUTTON_LANDMARK.id],
  [LIBRARY_AREA, LIBRARY_BUTTON_LANDMARK.id],
])

// コンテンツエリアの画面のボタン 1 つ（ウィジェットの id と、定義の content-area-tile の名前と絵と、その画面に替えるコマンド。コマンドがあれば、吹き出しにそのキーを添える。
// dialog があれば、押すと画面を替えずにそのダイアログを開く）
export type ContentAreaButton = {
  id: string
  title: MessageKey
  icon: ReactNode
  command?: CommandId
  dialog?: DialogTaking<undefined>
}

export function UserPanel({
  areas,
  shown,
  onShow,
}: {
  areas: readonly ContentAreaButton[]
  shown: string | undefined
  onShow: (to: string) => void
}) {
  const t = useMessages(kit)
  const translate = useT()
  // content-area-tile の dialog は引数を取らないダイアログ（ui.tsx の ContentAreaTile）
  const { openDialog } = useActions()
  const userName = useUserName()
  const avatar = useAvatar()
  const wideSearch = useWideSearchPanel()
  const settings = useCommand("@matomezu/base:settings-open")
  const usageTours = useCommand("@matomezu/base:usage-tours-open")
  const tilesLandmark = useLandmarkRef<HTMLDivElement>(AREA_TILES_LANDMARK.id)
  const usageToursLandmark = useLandmarkRef<HTMLButtonElement>(USAGE_TOURS_LANDMARK.id)
  const titleToolsLandmark = useLandmarkRef<HTMLSpanElement>(TITLE_TOOLS_LANDMARK.id)
  // 画面のボタンのランドマークの準備: コンテンツエリアにその画面を出す（スポットを離れると、出した画面のままなら戻す）
  const readArea = useReadPluginState(kit, CONTENT_AREA)
  const setArea = useSetPluginState(kit, CONTENT_AREA)
  const showFor = useCallback((to: string) => () => putForLandmark(() => readArea(), setArea, to), [readArea, setArea])
  // 横断検索のボタンのランドマークの準備: 横断検索のサイドパネルを開く（スポットを離れると、横断検索のままなら前の様子に戻す。
  // 前に閉じていれば閉じ、ほかのタブの組で開いていれば、その組とタブで開き直す）
  const panel = useLeftSidePanel()
  const openPanel = useOpenLeftSidePanel()
  const closePanel = useCloseLeftSidePanel()
  const searchNow = useRef({ wideSearch, panel })
  searchNow.current = { wideSearch, panel }
  const openSearch = useCallback(() => {
    if (searchNow.current.wideSearch.open) return () => {}
    const before = searchNow.current.panel
    searchNow.current.wideSearch.toggle()
    return () => {
      if (!searchNow.current.wideSearch.open) return
      if (before === NO_LEFT_SIDE_PANEL) closePanel()
      else openPanel(before.entries, before.tab)
    }
  }, [openPanel, closePanel])
  // 題の左の巣箱の絵（見た目だけ。チケットの帯の巣箱のボタンと同じ絵を、そのコマンドの id で引く）
  const birdhouse = useUiCatalog().commandIcons.get(SCREEN_TOGGLE.id)
  const update = useUpdateStatus()
  const bundledNewer = useBundledNewer()
  const newer = (update !== NO_UPDATE_STATUS && update.state === "newer") || bundledNewer.length > 0
  const openUpdates = useOpenSettings(UPDATE_CATEGORY)
  const tiles: Tile[] = [
    ...areas.map(a => ({
      label: translate(a.title),
      // コンテンツエリアを置くプラグインの絵が投げたら、絵を出さない（名前は tip と aria-label に残る）
      icon: (
        <PluginViewBoundary origin={{ kind: kit.name("content-area-tile"), id: a.id }} fallback={null}>
          {a.icon}
        </PluginViewBoundary>
      ),
      onClick: () => (a.dialog ? openDialog(a.dialog) : onShow(a.id)),
      pressed: a.id === shown,
      command: a.command,
      landmark: AREA_LANDMARKS.get(a.id),
      prepare: a.dialog ? undefined : showFor(a.id),
      shows: a.dialog ? undefined : CONTENT_AREA_LANDMARK.id,
    })),
    {
      label: t("Wide search"),
      icon: <SearchIcon />,
      onClick: wideSearch.toggle,
      pressed: wideSearch.open,
      landmark: WIDE_SEARCH_LANDMARK.id,
      prepare: openSearch,
      shows: LEFT_SIDE_PANEL_LANDMARK_ID,
    },
  ]
  return (
    <Panel>
      <Band spread>
        <h1 className={styles.title}>
          {newer ? (
            <Tip text={t("An update is available")} align="start">
              <button
                type="button"
                className={styles.birdhouse}
                data-newer=""
                aria-label={t("An update is available")}
                onClick={openUpdates}
              >
                {birdhouse}
              </button>
            </Tip>
          ) : (
            <span className={styles.birdhouse}>{birdhouse}</span>
          )}
          {t("Control center")}
        </h1>
        <span className={styles.titleTools} ref={titleToolsLandmark}>
          {settings.shown && (
            <IconButton label={t("Global settings")} onClick={() => settings.run()}>
              <GearIcon />
            </IconButton>
          )}
          {usageTours.shown && (
            <IconButton ref={usageToursLandmark} label={t("Usage tours")} onClick={() => usageTours.run()}>
              <HelpIcon />
            </IconButton>
          )}
        </span>
      </Band>
      <div className={styles.meRow}>
        <div className={styles.me}>
          <YouOrVisitor
            nameClass={styles.meName}
            you={
              <>
                <AvatarView asset={avatar} size={32} />
                <span className={styles.meName}>{userName === NO_NAME ? t("You") : userName}</span>
              </>
            }
          />
        </div>
        <ToolSwitchFrame shown={shown} />
      </div>
      <div className={styles.tiles} ref={tilesLandmark}>
        {tiles.map(tile =>
          tile.command ? (
            <CommandTile key={tile.label} tile={tile} command={tile.command} />
          ) : (
            <TileButton key={tile.label} tile={tile} />
          ),
        )}
      </div>
    </Panel>
  )
}

// 替えるコマンドのある画面のボタン（そのコマンドを出さない窓では描かない）
function CommandTile({ tile, command }: { tile: Tile; command: CommandId }) {
  return useCommand(command).shown ? <TileButton tile={tile} /> : null
}

// 画面のボタン 1 つ（ランドマークがあれば、それと準備を付ける）
function TileButton({ tile }: { tile: Tile }) {
  return tile.landmark ? <LandmarkTile tile={tile} landmark={tile.landmark} /> : <TileView tile={tile} />
}

function LandmarkTile({ tile, landmark }: { tile: Tile; landmark: string }) {
  const named = useLandmarkRef<HTMLButtonElement>(landmark)
  const prepared = useLandmarkPrepare<HTMLButtonElement>(landmark, tile.prepare ?? (() => () => {}), tile.shows)
  const ref = useCallback(
    (el: HTMLButtonElement | null) => {
      named(el)
      prepared(el)
    },
    [named, prepared],
  )
  return <TileView tile={tile} buttonRef={ref} />
}

function TileView({ tile, buttonRef }: { tile: Tile; buttonRef?: (el: HTMLButtonElement | null) => void }) {
  return (
    <Tip text={tile.label} align="start" command={tile.command}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.tile}
        aria-label={tile.label}
        aria-pressed={tile.pressed}
        onClick={tile.onClick}
      >
        {tile.icon}
      </button>
    </Tip>
  )
}

// あなたの枠の横の道具の切り替え（プロジェクトの画面を出している間だけ。ほかの画面では、道具は右プレスメニューから選ぶ。あなたの枠と同じ高さと枠で囲む）。
// shown は今出している画面（場所の値が置かれていない画面を指してプロジェクトに落ちた間も、プロジェクト）
function ToolSwitchFrame({ shown }: { shown: string | undefined }) {
  if (shown !== PROJECTS_AREA) return null
  return (
    <div className={styles.tools}>
      <ToolSwitch fill />
    </div>
  )
}
