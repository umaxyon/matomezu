// 右サイドパネル: 窓の右から出し、出た分だけステージの列を狭める入れ物。中身は、機能がスロットに置くウィジェット（幅はウィジェットの定義の rightSidePanel）。
// 開いたステージは窓いっぱいに広げ（分けていれば、もう片方の幅は 0）、閉じれば戻す。開け閉めの動きは入れ物が持ち、機能ごとに作らない
import { NO_STATE } from "../../../core/def/plugin-state"
import { NOTHING_OPENED } from "../../../core/stage"
import { calledStageOf } from "../../../store/commands/def"
import { kit } from "../kit"
import { RIGHT_SIDE_PANEL } from "./slots"
import {
  openedRestore,
  panelPageOf,
  RIGHT_SIDE_PANEL_RESTORE_STATE,
  RIGHT_SIDE_PANEL_STATE,
  type RightSidePanelOpen,
} from "./state"

// 呼ばれたステージで、右サイドパネルを中身 widget で開き、物 subject（付いた先は anchors、カレントは current）を見せる（ほかのプラグインのコマンドも、run の中から command で呼ぶ）。
// ステージはカレントにしない。restore が none なら、閉じたときに見え方を戻さない（開く前の見え方を覚えない。開き方は useOpenRightSidePanelAt と同じ）。
// 呼ばれたステージで何も開いていなければ出さない
export const RIGHT_SIDE_PANEL_OPEN = kit.defineCommand({
  id: "right-side-panel-open",
  title: "Open the right side panel",
  run: (
    ctx,
    a,
    {
      restore = "back",
      ...open
    }: Pick<RightSidePanelOpen, "widget" | "subject" | "anchors" | "current"> & { restore?: "back" | "none" },
  ) => {
    const now = calledStageOf(ctx)
    if (!now || now.opened === NOTHING_OPENED) return
    const panel = { ...open, book: now.opened.outermost.id, page: panelPageOf(now.opened) }
    a.updatePluginState(RIGHT_SIDE_PANEL_STATE, () => panel)
    if (restore === "back") a.updatePluginState(RIGHT_SIDE_PANEL_RESTORE_STATE, kept => openedRestore(kept, panel, now))
  },
  when: ctx => ctx.stage.opened !== NOTHING_OPENED,
})

// 開いている右サイドパネルを閉じる（Esc。右サイドパネルの中にフォーカスがあるときと、ステージで Esc が使われなかったとき（置こうとしている物の取り消しが先））
export const RIGHT_SIDE_PANEL_CLOSE = kit.defineCommand({
  id: "right-side-panel-close",
  title: "Close the right side panel",
  run: (_ctx, a) => a.resetPluginState(RIGHT_SIDE_PANEL_STATE),
  when: ctx => ctx.pluginState(RIGHT_SIDE_PANEL_STATE) !== NO_STATE,
})

// 右サイドパネルの中にフォーカスがある間のキーの範囲（名前はスロットと同じ）
export const RIGHT_SIDE_PANEL_KEY_SCOPE = kit.defineKeyScope({
  id: "right-side-panel",
  title: "Right side panel",
  commandsFrom: "stage",
})

export const RIGHT_SIDE_PANEL_KEYS = [
  kit.defineKey({
    id: "right-side-panel-close-escape",
    key: "Escape",
    command: RIGHT_SIDE_PANEL_CLOSE.id,
    scope: RIGHT_SIDE_PANEL,
  }),
  kit.defineKey({
    id: "right-side-panel-close-escape-global",
    key: "Escape",
    command: RIGHT_SIDE_PANEL_CLOSE.id,
    scope: "global",
  }),
]
export {
  type RIGHT_SIDE_PANEL_RESTORE_STATE,
  type RIGHT_SIDE_PANEL_STATE,
  RIGHT_SIDE_PANEL_STATES,
  type RightSidePanelOpen,
} from "./state"
