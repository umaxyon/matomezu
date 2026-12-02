// 右サイドパネルを開いているかの、base のプラグイン状態での持ち方: 開いたステージの right-side-panel に、出している中身と開いた所を持つ。
// 窓に 1 つだけで、ブックのデータにも画面の場所にも入れない

import {
  type NO_PAGE,
  type NOTHING_OPENED,
  type Opened,
  openedEntry,
  type Stage,
  shownPageId,
} from "../../../core/stage"
import { kit } from "../kit"

export interface RightSidePanelOpen {
  widget: string // 出している中身（右サイドパネルのスロットに置いたウィジェットの id）
  subject: string // 中身が見せている物の id
  book: string // 開いたときのブック
  page: string | typeof NO_PAGE // 開いたときのページ（ページを開いていなければ NO_PAGE）
}

// ステージの右サイドパネル（開いていなければ無い）
export const RIGHT_SIDE_PANEL_STATE = kit.definePluginStateOf<RightSidePanelOpen>()({
  id: "right-side-panel",
  scope: "stage",
})

export const RIGHT_SIDE_PANEL_STATES = [RIGHT_SIDE_PANEL_STATE] as const

// 右サイドパネルの開いている物に書く、開いているページの id（ページを開いていなければ NO_PAGE）
export const panelPageOf = (opened: Opened | typeof NOTHING_OPENED): string | typeof NO_PAGE => shownPageId(opened)

// 開いたときのブックとページが、今ステージで開いているものと同じか（違えば、右サイドパネルは閉じる）
export const stillOn = (open: RightSidePanelOpen, stage: Pick<Stage, "opened">): boolean =>
  openedEntry(stage.opened)?.id === open.book && panelPageOf(stage.opened) === open.page

// ステージの並びで分けたステージそれぞれの伸び（flex-grow）: 右サイドパネルを開いていれば、開いたステージ panel が 1・もう片方が 0。開いていなければ分けた割合 share
export const columnGrow = (stage: string, i: number, panel: string | null, share: number): number =>
  panel !== null ? (stage === panel ? 1 : 0) : i === 0 ? share : 1 - share

// 押しで右サイドパネルを閉じるか: 左ボタンで、右サイドパネルの外の、閉じない所（ダイアログ・メニューなど）でもない所を、紙をずらす間（ずらす道具・印刷プレビュー）でないときに押したとき
export const pressCloses = (press: { button: number; inside: boolean; kept: boolean; pans: boolean }): boolean =>
  press.button === 0 && !press.inside && !press.kept && !press.pans
