// 利用者パネル（サイドカラムに置く）: 題（全体設定の歯車）・あなたとその横の道具の切り替え（プロジェクトの画面の間だけ）・ボタンの並び（スロット content-areas の並び。郵便箱・書庫・プロジェクト・横断検索など。入らなければ折り返す）。
// 画面のボタンはコンテンツエリアをその画面に替え、左サイドパネルのボタンはそのタブを開け閉めし、全体設定は設定画面を開く。
// 新しい版（matomezu の、または同梱プラグインの）があれば、題の左の巣箱が金色と元の色を行き来し、押すと設定画面の「更新」を開く
import { type ReactNode, useCallback, useContext, useRef } from "react"
import type { WidgetId } from "../../../plugin-api"
import { type CommandId, NO_NAME } from "../../../plugin-api"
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
  CornerCount,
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
  useLeftSidePanelShows,
  useOpenLeftSidePanel,
  useOpenSettings,
  useToggleLeftSidePanel,
  useUpdateStatus,
  useUserName,
  YouOrVisitor,
} from "../../base/ui"
import { CONTENT_AREA } from "../control-center"
import { kit } from "../kit"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA, WIDE_SEARCH_TILE } from "../slots"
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
import { type PanelTile, type ScreenTile, useContentAreas } from "./areas"
import { Compact } from "./compact"
import { FittedTitle } from "./FittedTitle"
import styles from "./UserPanel.module.css"

// base のランドマーク: 開いている左サイドパネル（左サイドパネルを開け閉めするボタンが出す物）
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

// コントロールセンターが置くボタンのランドマーク（スロット content-areas のウィジェットの id ごと）
const TILE_LANDMARKS = new Map<string, string>([
  [PROJECTS_AREA, PROJECTS_BUTTON_LANDMARK.id],
  [MAILBOX_AREA, MAILBOX_BUTTON_LANDMARK.id],
  [LIBRARY_AREA, LIBRARY_BUTTON_LANDMARK.id],
  [WIDE_SEARCH_TILE, WIDE_SEARCH_LANDMARK.id],
])

// サイドカラムの利用者パネル（スロット side-column に置くウィジェット user-panel のビュー）
export function UserPanel() {
  const t = useMessages(kit)
  const userName = useUserName()
  const avatar = useAvatar()
  const settings = useCommand("@matomezu/base:settings-open")
  const usageTours = useCommand("@matomezu/base:usage-tours-open")
  const compact = useContext(Compact)
  const usageToursLandmark = useLandmarkRef<HTMLButtonElement>(USAGE_TOURS_LANDMARK.id)
  const titleToolsLandmark = useLandmarkRef<HTMLSpanElement>(TITLE_TOOLS_LANDMARK.id)
  const { current } = useContentAreas()
  // 題の左の巣箱の絵（見た目だけ。チケットの帯の巣箱のボタンと同じ絵を、そのコマンドの id で引く）
  const birdhouse = useUiCatalog().commandIcons.get(SCREEN_TOGGLE.id)
  const update = useUpdateStatus()
  const bundledNewer = useBundledNewer()
  const newer = (update !== NO_UPDATE_STATUS && update.state === "newer") || bundledNewer.length > 0
  const openUpdates = useOpenSettings(UPDATE_CATEGORY)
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
          <FittedTitle text={t("Control center")} />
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
        <ToolSwitchFrame shown={current?.id} />
      </div>
      <AreaButtons start={compact?.count ?? 0} />
    </Panel>
  )
}

// 帯に収まる分と残りに分ける。ボタンとそのランドマークは一度だけ描く。
export function AreaButtons({ start, top = false }: { start: number; top?: boolean }) {
  const compact = useContext(Compact)
  const tilesLandmark = useLandmarkRef<HTMLDivElement>(AREA_TILES_LANDMARK.id)
  const { tiles, current, show } = useContentAreas()
  const placed = top ? tiles.slice(0, compact?.count) : tiles.slice(start)
  if (!top && !placed.length) return null
  return (
    <div className={styles.tiles} data-top={top} ref={top || !compact ? tilesLandmark : undefined}>
      {placed.map(tile =>
        tile.kind === "panel" ? (
          <PanelTileButton key={tile.id} tile={tile} />
        ) : (
          <ScreenTileButton
            key={tile.id}
            tile={tile}
            shown={!compact?.people && tile.id === current?.id}
            onShow={id => {
              compact?.close()
              show(id)
            }}
          />
        ),
      )}
    </div>
  )
}

// コンテンツエリアに画面を出すボタン（dialog があれば、画面を替えずにそのダイアログを開く）。
// ランドマークの準備: コンテンツエリアにその画面を出す（スポットを離れると、出した画面のままなら戻す）
function ScreenTileButton({ tile, shown, onShow }: { tile: ScreenTile; shown: boolean; onShow: (to: string) => void }) {
  const translate = useT()
  // content-area-tile の dialog は引数を取らないダイアログ（ui.tsx の ContentAreaTile）
  const { openDialog } = useActions()
  const readArea = useReadPluginState(kit, CONTENT_AREA)
  const setArea = useSetPluginState(kit, CONTENT_AREA)
  const id = tile.id
  const prepare = useCallback(() => putForLandmark(() => readArea(), setArea, id), [readArea, setArea, id])
  const { dialog } = tile
  return (
    <TileButton
      tile={{
        label: translate(tile.title),
        icon: <TileIcon id={id} icon={tile.icon} useCount={tile.useCount} />,
        onClick: () => (dialog ? openDialog(dialog) : onShow(id)),
        pressed: shown,
        command: tile.command,
        landmark: TILE_LANDMARKS.get(id),
        prepare: dialog ? undefined : prepare,
        shows: dialog ? undefined : CONTENT_AREA_LANDMARK.id,
      }}
    />
  )
}

// 左サイドパネルのエントリを開け閉めするボタン（横断検索など）。
// ランドマークの準備: そのエントリで左サイドパネルを開く（スポットを離れると、そのエントリのままなら前の様子に戻す。
// 前に閉じていれば閉じ、ほかのタブの組で開いていれば、その組とタブで開き直す）
function PanelTileButton({ tile }: { tile: PanelTile }) {
  const translate = useT()
  const toggle = useToggleLeftSidePanel()
  const open = useLeftSidePanelShows(tile.entries)
  const panel = useLeftSidePanel()
  const openPanel = useOpenLeftSidePanel()
  const closePanel = useCloseLeftSidePanel()
  const now = useRef({ open, panel })
  now.current = { open, panel }
  const { entries } = tile
  const prepare = useCallback(() => {
    if (now.current.open) return () => {}
    const before = now.current.panel
    toggle(entries)
    return () => {
      if (!now.current.open) return
      if (before === NO_LEFT_SIDE_PANEL) closePanel()
      else openPanel(before.entries, before.tab)
    }
  }, [toggle, entries, openPanel, closePanel])
  return (
    <TileButton
      tile={{
        label: translate(tile.title),
        icon: <TileIcon id={tile.id} icon={tile.icon} useCount={tile.useCount} />,
        onClick: () => toggle(entries),
        pressed: open,
        command: tile.command,
        landmark: TILE_LANDMARKS.get(tile.id),
        prepare,
        shows: LEFT_SIDE_PANEL_LANDMARK_ID,
      }}
    />
  )
}

// ボタンの絵と、角の数（ボタンを置くプラグインの絵や数を読むフックが投げたら、それだけを出さない。名前は tip と aria-label に残る）
function TileIcon({ id, icon, useCount }: { id: string; icon: ReactNode; useCount?: () => number }) {
  return (
    <>
      <PluginViewBoundary origin={{ kind: kit.name("content-area-tile"), id }} fallback={null}>
        {icon}
      </PluginViewBoundary>
      {useCount && (
        <PluginViewBoundary origin={{ kind: kit.name("content-area-tile-count"), id }} fallback={null}>
          <span className={styles.count}>
            <TileCount use={useCount} />
          </span>
        </PluginViewBoundary>
      )}
    </>
  )
}

function TileCount({ use }: { use: () => number }) {
  return <CornerCount total={use()} />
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
