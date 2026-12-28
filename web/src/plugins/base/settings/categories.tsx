// 設定カテゴリ: スロット settings-categories に置くウィジェット。左の一覧に題名 title を出し、選ぶと右に中身を出す。
// 中身は view か、利用者の設定の項目の id の並び settings（UserSettings がその項目だけを並べる）。base は「全体」（ほかの設定カテゴリが名指していない
// 利用者の設定の全部）と「ショートカットキー」を置き、プラグインは自分の設定カテゴリを足せる（並びと出すかは UI マッピングが決める）
import type { ReactNode } from "react"
import type { MessageKey } from "../../../core/i18n/i18n"
import { defineWidget } from "../../../ui/layout"
import { DEVELOPER_LOG } from "../developer-log"
import { kit } from "../kit"
import { NOTE_EXPIRY } from "../note/expiry"
import { PARTICIPANT_ALIVE } from "../participant/alive"
import { CONTEXT_SCALE } from "../participant/context-gauge"
import { LISTED_WORKROOMS_SETTING } from "../participant/listed-workrooms"
import { OPEN_BUTTON } from "../participant/open-choice"
import { SESSION_RENAME } from "../participant/work-title"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { ArrangementPane } from "./ArrangementPane"
import { ENABLED_PLUGINS } from "./enabled-plugins"
import { GeneralHead } from "./GeneralHead"
import { KeysPane } from "./KeysPane"
import { SETTINGS_CATEGORIES } from "./settings-screen"
import { UserSettings } from "./UserSettings"
import { UI_MAPPING_CHANGES } from "./ui-mapping-changes"
import { AVATAR, USER_NAME } from "./user-settings"

// 設定カテゴリのウィジェット。settings は名指す利用者の設定の項目（「全体」に出さない）で、view を書かなければ UserSettings がそれを並べ、書けば view が中身を描く。
// place は、追加プラグインが既定の UI マッピングに足してほしいとき（true なら末尾、before・after ならその設定カテゴリの前・後ろ）
export const defineSettingsCategory = <const Id extends string>(
  def: { id: Id; title: MessageKey; place?: PlaceInSlot } & (
    | { settings: readonly string[]; view?: () => ReactNode }
    | { view: () => ReactNode; settings?: never }
  ),
) => {
  const settings = def.settings
  return defineWidget({
    id: def.id,
    slots: [SETTINGS_CATEGORIES],
    ...(def.place ? { place: placeIn(SETTINGS_CATEGORIES, def.place) } : {}),
    settingsCategory: { title: def.title, ...(settings ? { settings } : {}) },
    view: def.view ?? (() => <UserSettings settings={settings} />),
  })
}

// 全体: 頭の行（アバターとユーザー名。GeneralHead）と、ほかの設定カテゴリが名指していない利用者の設定の全部
export const GENERAL_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-general"),
  title: kit.message("General"),
  settings: [USER_NAME.id, AVATAR.id],
  view: () => (
    <>
      <GeneralHead />
      <UserSettings />
    </>
  ),
})

// ワークルーム: ワークルームの AI にかかわる利用者の設定（伝言・参加・コンテキストバー・セッション名・AI のアプリに出す matomezu を開くボタン・AI に見せるワークルーム）
export const WORKROOM_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-workroom"),
  title: kit.message("Workroom"),
  settings: [
    NOTE_EXPIRY.id,
    PARTICIPANT_ALIVE.id,
    CONTEXT_SCALE.id,
    SESSION_RENAME.id,
    OPEN_BUTTON.id,
    LISTED_WORKROOMS_SETTING.id,
  ],
})

// プラグイン: 追加プラグインの有効・無効と、作る人向けの実行ログ
export const PLUGINS_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-plugins"),
  title: kit.message("Plugins"),
  settings: [ENABLED_PLUGINS.id, DEVELOPER_LOG.id],
})

// パーツポジション: 利用者が並べ替え・隠せるスロット・メニューと、項目を隠せる右クリックのメニュー（UI マッピングの差分）
export const ARRANGEMENT_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-arrangement"),
  title: kit.message("Arrangement"),
  settings: [UI_MAPPING_CHANGES.id],
  view: ArrangementPane,
})

export const KEYS_CATEGORY = defineSettingsCategory({
  id: kit.name("settings-keys"),
  title: kit.message("Shortcut keys"),
  view: KeysPane,
})
