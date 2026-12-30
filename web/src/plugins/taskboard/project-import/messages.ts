// project-import の文言
import { defineMessages } from "../../../plugin-api"

export const PROJECT_IMPORT_MESSAGES = defineMessages({
  "Import a project": { en: "Import a project", ja: "プロジェクトのインポート" },
  Import: { en: "Import", ja: "インポート" },
  Replace: { en: "Replace", ja: "入れ替える" },
  "Cancel import": { en: "Cancel", ja: "やめる" },
  File: { en: "File", ja: "ファイル" },
  "In it": { en: "In it", ja: "入っている物" },
  "list separator": { en: ", ", ja: "・" },
  "Tickets {count}": { en: "Tickets {count}", ja: "チケット {count}" },
  "Tickets {count} (now {now})": { en: "Tickets {count} (now {now})", ja: "チケット {count}（今は {now}）" },
  "Stories {count}": { en: "Stories {count}", ja: "ストーリー {count}" },
  "Books {count}": { en: "Books {count}", ja: "ブック {count}" },
  "Images {count}": { en: "Images {count}", ja: "画像 {count}" },
  "Assignees of workrooms not on this matomezu are taken off. Who made each ticket stays.": {
    en: "Assignees of workrooms not on this matomezu are taken off. Who made each ticket stays.",
    ja: "この matomezu に無いワークルームの担当は外れます。起票した者の名前はそのまま",
  },
  "“{name}” is here already. Its contents are removed and replaced with this file's. Tickets not in the file and their worker books are gone.":
    {
      en: "“{name}” is here already. Its contents are removed and replaced with this file's. Tickets not in the file and their worker books are gone.",
      ja: "「{name}」はもうあります。今の中身を消して、このファイルの中身に入れ替えます。ファイルに無いチケットとそのワーカーブックは消えます",
    },
  "Take a backup": { en: "Take a backup", ja: "バックアップを取る" },
  "Backup taken": { en: "Backup taken", ja: "バックアップを取りました" },
  "Could not take a backup": { en: "Could not take a backup", ja: "バックアップを取れませんでした" },
  "Backup settings": { en: "Backup settings", ja: "バックアップの設定" },
  "It has things of plugins not installed: {plugins}": {
    en: "It has things of plugins not installed: {plugins}",
    ja: "入っていないプラグインの物があります: {plugins}",
  },
  "It has things that do not fit this matomezu: {kinds}": {
    en: "It has things that do not fit this matomezu: {kinds}",
    ja: "この matomezu の形に合わない物があります: {kinds}",
  },
  "{count} things in it are on this matomezu already outside the project": {
    en: "{count} things in it are on this matomezu already outside the project",
    ja: "このプロジェクトの外に、同じ物が {count} 個あります",
  },
  "Someone is changing this project in another window. Try again when it is done.": {
    en: "Someone is changing this project in another window. Try again when it is done.",
    ja: "ほかの窓で、このプロジェクトを直しています。直し終えてからやり直してください",
  },
  "This matomezu does not take {count} of its images. They are left out of the import.": {
    en: "This matomezu does not take {count} of its images. They are left out of the import.",
    ja: "この matomezu が受け付けない画像 {count} 枚は、抜いてインポートします",
  },
  "Where the images are": { en: "Where the images are", ja: "画像のある所" },
  "This is not a project archive": {
    en: "This is not a project archive",
    ja: "プロジェクトアーカイブのファイルではありません",
  },
  "A newer matomezu exported this file. Update matomezu.": {
    en: "A newer matomezu exported this file. Update matomezu.",
    ja: "新しい版の matomezu で書き出したファイルです。matomezu を新しくしてください",
  },
  "Could not read the file": { en: "Could not read the file", ja: "ファイルを読めませんでした" },
  "Could not import the project": { en: "Could not import the project", ja: "インポートできませんでした" },
  "kind:page": { en: "pages", ja: "ページ" },
  "kind:book": { en: "books", ja: "ブック" },
  "kind:counter": { en: "numbers", ja: "番号" },
  "kind:scope": { en: "things outside the project", ja: "プロジェクトの外の物" },
  "kind:root": { en: "the project", ja: "プロジェクト" },
  "kind:ticket": { en: "tickets", ja: "チケット" },
  "kind:story": { en: "stories", ja: "ストーリー" },
  "kind:history": { en: "ticket histories", ja: "チケットの履歴" },
})
