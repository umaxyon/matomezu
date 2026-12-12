// バックアップの文言
import { defineMessages } from "../../../core/i18n/messages"

export const BACKUP_MESSAGES = defineMessages({
  Database: { en: "Database", ja: "データベース" },
  "See database.json. SQLite and PostgreSQL can be used": {
    en: "See database.json. SQLite and PostgreSQL can be used",
    ja: "database.json 参照。sqlite と postgres が指定可能",
  },
  "Take backups": { en: "Take backups", ja: "バックアップを取る" },
  Folder: { en: "Folder", ja: "置き場" },
  "Use the default folder": { en: "Use the default folder", ja: "既定の置き場に" },
  "Write the path of a folder. Backups in the old folder stay there": {
    en: "Write the path of a folder. Backups in the old folder stay there",
    ja: "フォルダのパスを書きます。前の置き場のバックアップは動かしません",
  },
  "matomezu cannot write in this folder": {
    en: "matomezu cannot write in this folder",
    ja: "このフォルダには書けません",
  },
  "Could not change the settings": { en: "Could not change the settings", ja: "設定を変えられませんでした" },
  "The data is backed up once a day (on days with changes) and before the data format changes": {
    en: "The data is backed up once a day (on days with changes) and before the data format changes",
    ja: "データを毎日 1 回（変更のあった日だけ）と、版を上げてデータの形が変わる前に取ります",
  },
  "Backups to keep": { en: "Backups to keep", ja: "残す数" },
  "Back up now": { en: "Back up now", ja: "今すぐ取る" },
  "Backing up…": { en: "Backing up…", ja: "取っています…" },
  "Could not back up": { en: "Could not back up", ja: "取れませんでした" },
  "Taken at": { en: "Taken at", ja: "取った時刻" },
  Reason: { en: "Reason", ja: "きっかけ" },
  Size: { en: "Size", ja: "大きさ" },
  "No backups yet": { en: "No backups yet", ja: "バックアップはまだありません" },
  Daily: { en: "Daily", ja: "毎日" },
  Manual: { en: "Manual", ja: "手動" },
  "Before the data format changed": { en: "Before the data format changed", ja: "データの形が変わる前" },
  "Before a restore": { en: "Before a restore", ja: "リストアする前" },
  "Restore the data": { en: "Restore", ja: "リストア" },
  "From a newer version": { en: "From a newer version", ja: "新しい版のデータ" },
  "Keeps the newest 3 of each of “Before the data format changed” and “Before a restore”": {
    en: "Keeps the newest 3 of each of “Before the data format changed” and “Before a restore”",
    ja: "「データの形が変わる前」「リストアする前」は、それぞれ新しい 3 つを残します",
  },
  "When the screen does not open, type this in a terminal to restore": {
    en: "When the screen does not open, type this in a terminal to restore",
    ja: "画面が開けないときは、端末でこれを打つとリストアできます",
  },
  "Restore the data as it was at {at}?": {
    en: "Restore the data as it was at {at}?",
    ja: "{at} の状態にリストアしますか",
  },
  "Changes made after that are lost (the data as it is now is backed up first)": {
    en: "Changes made after that are lost (the data as it is now is backed up first)",
    ja: "そのあとの変更は消えます（今の状態はバックアップに取ります）",
  },
  "matomezu restarts, and the open screens are to be reloaded": {
    en: "matomezu restarts, and the open screens are to be reloaded",
    ja: "matomezu を起動し直し、開いている画面は読み込み直します",
  },
  "When paired with other hosts, this host may get out of step with them (pairings and messages go back to that time too)":
    {
      en: "When paired with other hosts, this host may get out of step with them (pairings and messages go back to that time too)",
      ja: "ほかのホストとペアリングしているときは、相手とずれることがあります（ペアリングやメッセージもこの時点に戻ります）",
    },
  "The conversations and memories of the AIs that joined do not go back. The AIs are told of the restore": {
    en: "The conversations and memories of the AIs that joined do not go back. The AIs are told of the restore",
    ja: "参加中の AI の会話や記憶は戻りません。AI には知らせを送ります",
  },
  "Do not restore": { en: "Do not restore", ja: "やめる" },
  "Restoring… matomezu restarts": {
    en: "Restoring… matomezu restarts",
    ja: "リストアしています。matomezu を起動し直します",
  },
  "Could not restore the data": { en: "Could not restore the data", ja: "リストアできませんでした" },
  "This backup is no longer there": { en: "This backup is no longer there", ja: "このバックアップはもうありません" },
  "This backup is from a newer version of matomezu": {
    en: "This backup is from a newer version of matomezu",
    ja: "この版より新しい版のデータです",
  },
})
