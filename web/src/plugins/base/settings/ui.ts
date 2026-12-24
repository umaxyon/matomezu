// 利用者の設定の見た目: 土台が読む項目と利用者の文字の色のビュー、設定の並び

import { DEVELOPER_LOG } from "../developer-log"
import { DeveloperLogSetting } from "../developer-log/ui"
import { ContextScaleSetting } from "../participant/ContextScaleSetting"
import { CONTEXT_SCALE } from "../participant/context-gauge"
import { ListedWorkroomsSetting } from "../participant/ListedWorkroomsSetting"
import { LISTED_WORKROOMS_SETTING } from "../participant/listed-workrooms"
import { TextColorsSetting } from "../text/TextColorsSetting"
import { USER_TEXT_COLORS } from "../text/text-colors"
import { EnabledPluginsSetting } from "./EnabledPluginsSetting"
import { ENABLED_PLUGINS } from "./enabled-plugins"
import { SettingsDialog } from "./SettingsDialog"
import { SETTINGS_DIALOG } from "./settings-screen"
import { LANG, SKIN } from "./user-settings"
import { LangSetting, SkinSetting } from "./views"

export { UserSettings } from "./UserSettings"

export const SETTINGS_DIALOG_VIEWS = { [SETTINGS_DIALOG.id]: SettingsDialog }

export const USER_SETTING_VIEWS = {
  [LANG.id]: { control: LangSetting },
  [SKIN.id]: { control: SkinSetting },
  [USER_TEXT_COLORS.id]: { control: TextColorsSetting },
  [ENABLED_PLUGINS.id]: { control: EnabledPluginsSetting },
  [CONTEXT_SCALE.id]: { control: ContextScaleSetting },
  [LISTED_WORKROOMS_SETTING.id]: { control: ListedWorkroomsSetting },
  [DEVELOPER_LOG.id]: { control: DeveloperLogSetting },
}

export { AvatarView } from "./AvatarView"
export { ChoiceSetting, useRefusedLabel } from "./ChoiceSetting"
export {
  ARRANGEMENT_CATEGORY,
  defineSettingsCategory,
  GENERAL_CATEGORY,
  KEYS_CATEGORY,
  PLUGINS_CATEGORY,
  WORKROOM_CATEGORY,
} from "./categories"
export { useAvatar, useChangeUserSettings, useUserName, useUserNameGuard } from "./hooks"
export { SETTINGS_ICONS } from "./icons"
export { useOpenSettings } from "./open-settings"
export { SettingLine, type SettingLineMode, SettingLinePlace } from "./SettingLine"
export { NumberSettingControl, TextSettingControl } from "./UserSettings"
