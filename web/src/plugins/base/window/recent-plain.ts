// 窓のスクリーンのうち、ステージを並べないスクリーンを引く

import { type OpenedScreen, recent, type WindowState } from "../../../core/window"

// いちばん最近カレントにした、ステージを並べないスクリーン（無ければ undefined）
export const recentPlainScreen = (win: Pick<WindowState, "screens" | "order">): OpenedScreen | undefined =>
  recent(win, "plain")
