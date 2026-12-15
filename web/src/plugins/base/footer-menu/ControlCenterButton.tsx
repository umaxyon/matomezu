// コントロールセンターへ移るボタン（ウィジェット control-center-button。フッタメニューの右端に置く）
import { SCREEN_TOGGLE } from "../window"
import { MenuEntry } from "./MenuButton"

export const ControlCenterButton = () => <MenuEntry item={SCREEN_TOGGLE.id} align="end" />
