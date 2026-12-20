// 画面の分割のボタン（ウィジェット stage-split-button）: 画面を分割する。分けてあれば、分割をやめる
import { STAGE_SPLIT, STAGE_UNSPLIT } from "../stage"
import { MenuEntry } from "./MenuButton"

export const StageSplitButton = () => <MenuEntry item={{ either: [STAGE_SPLIT.id, STAGE_UNSPLIT.id] }} />
