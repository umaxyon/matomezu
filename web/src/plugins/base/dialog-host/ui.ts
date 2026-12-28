// ダイアログの置き場のウィジェット: 根に置き、開いているダイアログを描く。描くダイアログの中のスロット（設定カテゴリ・ダイアログのレイヤー）も開ける
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { SETTINGS_CATEGORIES } from "../settings/settings-screen"
import { DialogHost } from "./DialogHost"
import { DIALOG_LAYERS } from "./slots"

export const DIALOG_HOST = defineWidget({
  id: kit.name("dialog-host"),
  slots: ["root"],
  opens: [SETTINGS_CATEGORIES, DIALOG_LAYERS],
  view: DialogHost,
})

export { AlignDialogFrame } from "./AlignDialogFrame"
export { AreaModal } from "./AreaModal"
export { ChoiceSetting, useRefusedLabel } from "./ChoiceSetting"
export { ColorPicker, NO_COLOR, type Swatch } from "./ColorPicker"
export { CommitTextField } from "./CommitTextField"
export { Confirm, ModalForm, Notice } from "./Confirm"
export { Dialog } from "./Dialog"
export {
  ActionButton,
  Choices,
  ChoiceText,
  compactControlClass,
  controlClass,
  dividerClass,
  Field,
  Fields,
  Form,
  InheritChoices,
  inlineClass,
  Line,
  LinePart,
  MultiChoices,
  NO_CHOICE,
  Note,
  Problem,
  pairClass,
  type RowChoice,
  type RowChoiceGroup,
  RowChoices,
  rowClass,
  Section,
  SelectButton,
  Switch,
  SwitchPanel,
} from "./FormParts"
export { NOT_A_NUMBER, NumberInput } from "./NumberInput"
export { RunDialog } from "./RunDialog"
export { useRefusalText, useToastRefused } from "./refusal-hooks"
export { SettingLine, type SettingLineMode, SettingLinePlace } from "./SettingLine"
export { useOnUnmount } from "./useOnUnmount"
