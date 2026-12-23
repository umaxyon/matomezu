// 使い方のツアーの見た目: 一覧のダイアログのビューと、一覧を開くコマンドのアイコン（丸の中の ?）と、ツアーの絵を描く物
import { HELP_ICON } from "../utils/help-icon"
import { UsageToursDialog } from "./UsageToursDialog"
import { USAGE_TOUR_ROWS, USAGE_TOURS_DIALOG, USAGE_TOURS_OPEN } from "./usage-tour"

export const USAGE_TOUR_DIALOG_VIEWS = { [USAGE_TOURS_DIALOG.id]: UsageToursDialog }

// 使い方のツアーのダイアログのビューが描くスロット
export const USAGE_TOUR_DIALOG_SLOTS = { [USAGE_TOURS_DIALOG.id]: [USAGE_TOUR_ROWS] }

export const USAGE_TOUR_ICONS = { [USAGE_TOURS_OPEN.id]: HELP_ICON }
export { useStartTourValue } from "./start"
export { TourPicture } from "./TourPicture"
export { UsageTourRow } from "./UsageTourRow"
