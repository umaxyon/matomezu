// 設定の文言
import { defineMessages } from "../../../core/i18n/messages"

export const SETTINGS_MESSAGES = defineMessages({
  // 書けない選択肢と、その理由（ChoiceSetting）
  "{choice}: {reason}": { en: "{choice}: {reason}", ja: "{choice}：{reason}" },
  // 利用者名の項目
  "User name": { en: "User name", ja: "ユーザー名" },
  // 全体設定の頭の行と、ユーザー名とアバターを変えるダイアログ（GeneralHead.tsx・AvatarDialog.tsx）
  Avatar: { en: "Avatar", ja: "アバター" },
  Change: { en: "Change", ja: "変える" },
  "User name and avatar": { en: "User name and avatar", ja: "ユーザー名とアバター" },
  "Drop an image here": { en: "Drop an image here", ja: "ここに画像をドロップ" },
  "This image cannot be used": { en: "This image cannot be used", ja: "この画像は使えません" },
  You: { en: "You", ja: "あなた" },
  "Enter a user name": { en: "Enter a user name", ja: "ユーザー名を入力してください" },
  // 追加プラグインの有効・無効の設定（EnabledPluginsSetting.tsx）
  "Added plugins": { en: "Added plugins", ja: "追加プラグイン" },
  "UI mapping changes": { en: "UI mapping changes", ja: "パーツポジションの変更" },
  "{id} v{version}": { en: "{id} v{version}", ja: "{id} v{version}" },
  "No added plugins": { en: "No plugins have been added", ja: "追加したプラグインはありません" },
  "⚠ An error occurred while drawing on this screen (it goes away when you reload)": {
    en: "⚠ An error occurred while drawing on this screen (it goes away when you reload)",
    ja: "⚠ この画面で、描くときにエラーが起きました（読み直すと消えます）",
  },
  "⚠ {count} pages of this plugin are in the unreadable folder": {
    en: "⚠ {count} pages of this plugin are in the unreadable folder",
    ja: "⚠ このプラグインのページ {count} 枚が読めない物のフォルダにあります",
  },
  "⚠ {count} items of this plugin are in the unreadable folder": {
    en: "⚠ {count} items of this plugin are in the unreadable folder",
    ja: "⚠ このプラグインの物 {count} 件が読めない物のフォルダにあります",
  },
  "Open the unreadable folder from a plugin row": { en: "Open", ja: "開く" },
  "⚠ Some of its definitions do not work. Ask the AI for details": {
    en: "⚠ Some of its definitions do not work. Ask the AI for details",
    ja: "⚠ 定義の一部が効いていません。詳しくは AI に聞いてください",
  },
  "⚠ Not working: its dependency {plugin} is not added": {
    en: "⚠ Not working: its dependency {plugin} is not added",
    ja: "⚠ 動いていません: 依存先の {plugin} が入っていません",
  },
  "⚠ Not working: its dependency {plugin} is off": {
    en: "⚠ Not working: its dependency {plugin} is off",
    ja: "⚠ 動いていません: 依存先の {plugin} がオフです",
  },
  "⚠ Not working: its dependency {plugin} is v{version}, which does not fit {range}": {
    en: "⚠ Not working: its dependency {plugin} is v{version}, which does not fit {range}",
    ja: "⚠ 動いていません: 依存先の {plugin} の版 v{version} が {range} に合いません",
  },
  "⚠ It could not be turned on. Tell its maker. Ask the AI for the reason": {
    en: "⚠ It could not be turned on. Tell its maker. Ask the AI for the reason",
    ja: "⚠ オンにできませんでした。作り手に伝えてください。理由は AI に聞いてください",
  },
  "⚠ Not working: its dependencies form a loop": {
    en: "⚠ Not working: its dependencies form a loop",
    ja: "⚠ 動いていません: 依存が輪になっています",
  },
  "⚠ It could not be read at startup, so it was removed": {
    en: "⚠ It could not be read at startup, so it was removed. Start again with another version, or tell its maker. Ask the AI for the reason",
    ja: "⚠ 起動のときに読めなかったので外しました。ほかの版にして起動し直すか、作り手に知らせてください。理由は AI に聞くと分かります",
  },
  "{name} ({folder})": { en: "{name} ({folder})", ja: "{name}（{folder}）" },
  "Disable {plugin}?": { en: "Disable {plugin}?", ja: "{plugin} を無効にしますか？" },
  "Disabling it reloads the screen": { en: "Disabling it reloads the screen", ja: "無効にすると画面を読み直します" },
  "Plugins that use {plugin} stop working too: {plugins}": {
    en: "Plugins that use {plugin} stop working too: {plugins}",
    ja: "{plugin} を使う次のプラグインも動かなくなります: {plugins}",
  },
  "Disabling {plugin} makes these unreadable. They move to the unreadable folder": {
    en: "Disabling {plugin} makes these unreadable. They move to the unreadable folder",
    ja: "{plugin} を無効にすると、次の物が読めなくなり、読めない物のフォルダへ移ります",
  },
  "{count} pages": { en: "{count} pages", ja: "ページ {count} 枚" },
  "{count} items": { en: "{count} items", ja: "{count} 件" },
  'Book "{place}": {count} pages': { en: 'Book "{place}": {count} pages', ja: "・ブック「{place}」 {count} 枚" },
  'Book "{place}": {count} items': { en: 'Book "{place}": {count} items', ja: "・ブック「{place}」 {count} 件" },
  'Folder "{place}": {count} pages': {
    en: 'Folder "{place}": {count} pages',
    ja: "・フォルダ「{place}」のページ {count} 枚",
  },
  'Folder "{place}": {count} items': { en: 'Folder "{place}": {count} items', ja: "・フォルダ「{place}」 {count} 件" },
  "Enable it again and they go back where they were": {
    en: "Enable it again and they go back where they were",
    ja: "有効に戻すと、元の場所へ戻ります",
  },
  "{count} more places": { en: "{count} more places", ja: "・ほか {count} か所" },
  Disable: { en: "Disable", ja: "無効にする" },
  "Enable {plugin}?": { en: "Enable {plugin}?", ja: "{plugin} を有効にしますか" },
  "This plugin runs with the same power as the matomezu screen. Enable only plugins you trust": {
    en: "This plugin runs with the same power as the matomezu screen. Enable only plugins you trust",
    ja: "このプラグインは matomezu の画面と同じ力で動きます。信頼できる物だけ有効にしてください",
  },
  "Enabling it reloads the screen": { en: "Enabling it reloads the screen", ja: "有効にすると画面を読み直します" },
  Enable: { en: "Enable", ja: "有効にする" },
  "Enabling {plugin}…": { en: "Enabling {plugin}…", ja: "{plugin} を有効にしています…" },
  "Disabling {plugin}…": { en: "Disabling {plugin}…", ja: "{plugin} を無効にしています…" },
  "Uninstalling {plugin}…": { en: "Uninstalling {plugin}…", ja: "{plugin} をアンインストールしています…" },
  "The screen reloads when it is done": { en: "The screen reloads when it is done", ja: "終わると画面を読み直します" },
  "It is taking longer than usual": { en: "It is taking longer than usual", ja: "いつもより時間がかかっています" },
  "Close this and check the plugin row": {
    en: "Close this and check the plugin row",
    ja: "閉じて、プラグインの行を確かめてください",
  },

  "Close the wait": { en: "Close", ja: "閉じる" },
  "Do not enable": { en: "Cancel", ja: "やめる" },
  "Could not check what will move": { en: "Could not check what will move", ja: "移る物を確かめられませんでした" },
  "Uninstall from a plugin row": { en: "Uninstall", ja: "アンインストール" },
  "Uninstall {plugin}?": { en: "Uninstall {plugin}?", ja: "{plugin} をアンインストールしますか" },
  "{count} pages move to the unreadable folder": {
    en: "{count} pages move to the unreadable folder",
    ja: "ページ {count} 枚が読めない物のフォルダへ移ります",
  },
  "{count} items move to the unreadable folder": {
    en: "{count} items move to the unreadable folder",
    ja: "{count} 個の物が読めない物のフォルダへ移ります",
  },
  "Install and enable it again and they go back where they were": {
    en: "Install and enable it again and they go back where they were",
    ja: "入れ直して有効にすると、元の場所へ戻ります",
  },
  "{count} marks of this plugin are removed and do not come back when it is installed again": {
    en: "{count} marks of this plugin are removed and do not come back when it is installed again",
    ja: "このプラグインの印 {count} 件は消え、入れ直しても戻りません",
  },
  "Uninstalling it reloads the screen": { en: "Uninstalling it reloads the screen", ja: "画面を読み直します" },
  Uninstall: { en: "Uninstall", ja: "アンインストールする" },
  "Do not uninstall": { en: "Cancel", ja: "やめる" },
  "Could not uninstall. Ask the AI for the reason": {
    en: "Could not uninstall. Ask the AI for the reason",
    ja: "アンインストールできませんでした。理由は AI に聞いてください",
  },
  Plugins: { en: "Plugins", ja: "プラグイン" },
  // パーツポジションの設定カテゴリ（ArrangementPane.tsx）
  Arrangement: { en: "Arrangement", ja: "パーツポジション" },
  "Only {plugin}'s": { en: "Only {plugin}'s", ja: "{plugin}の物だけ" },
  "Show all places": { en: "Show all places", ja: "全部の区画を出す" },
  'Showing only "{plugin}"': { en: 'Showing only "{plugin}"', ja: "「{plugin}」だけを出しています" },
  "Show all": { en: "Show all", ja: "すべて見る" },
  "Show in Arrangement": { en: "Show in Arrangement", ja: "パーツポジションで見る" },
  "Reset to default": { en: "Reset to default", ja: "既定に戻す" },
  "Move {name} up": { en: "Move {name} up", ja: "{name}を前へ" },
  "Move {name} down": { en: "Move {name} down", ja: "{name}を後ろへ" },
  "Show {name} in its place": { en: "Show {name} in its place", ja: "{name}を出す" },
  "(hidden)": { en: " (hidden)", ja: "（隠した）" },
  "(cannot be hidden)": { en: " (cannot be hidden)", ja: "（隠せない）" },
  Language: { en: "Language", ja: "言語" },
  Skin: { en: "Skin", ja: "スキン" },
  "Shortcut keys": { en: "Shortcut keys", ja: "ショートカットキー" },
  Settings: { en: "Settings", ja: "設定" },
  Auto: { en: "Auto", ja: "自動" },
  "Open settings": { en: "Open settings", ja: "設定を開く" },
  General: { en: "General", ja: "全体" },
  Workroom: { en: "Workroom", ja: "ワークルーム" },
  Close: { en: "Close", ja: "閉じる" },
  "Search shortcut keys": { en: "Search shortcut keys", ja: "ショートカットキーを探す" },
  "Reset all": { en: "Reset all", ja: "全部を既定に戻す" },
  Reset: { en: "Reset", ja: "既定に戻す" },
  "Remove {key} from {command}": { en: "Remove {key} from {command}", ja: "「{command}」から {key} を外す" },
  "Add a key to {command}": { en: "Add a key to {command}", ja: "「{command}」にキーを足す" },
  "Press a key": { en: "Press a key", ja: "キーを押してください" },
  "Press a key for {command}": { en: "Press a key for {command}", ja: "「{command}」に足すキーを押す" },
  "{key} is used by {other}. It will stop working there": {
    en: "{key} is used by {other}. It will stop working there",
    ja: "{key} は「{other}」で使っています。付けるとそちらでは効かなくなります",
  },
  Assign: { en: "Assign", ja: "付ける" },
  "{key} is not working: {other} uses it first": {
    en: "{key} is not working: {other} uses it first",
    ja: "{key} は効いていません（「{other}」が先に使っています）",
  },
  "No shortcut keys match": { en: "No shortcut keys match", ja: "当てはまるショートカットキーはありません" },
  "Reset all shortcut keys to the defaults?": {
    en: "Reset all shortcut keys to the defaults?",
    ja: "ショートカットキーを全部、既定に戻しますか",
  },
  "Turn on and off, and reorder, what plugins added.": {
    en: "Turn on and off, and reorder, what plugins added.",
    ja: "プラグインから追加された機能の On/Off、表示順変更ができます。",
  },
  "Change the arrangement": { en: "Change", ja: "変更する" },
})
