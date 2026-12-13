// リリースノートの文言（プロジェクト情報のフォルダ、リリースノートのページの名前、書くアクション、書ける者の認可ステップ、ストーリーの地図のボタン、消したチケットのリリースノートの行）
import { defineMessages } from "../../../plugin-api"

export const RELEASE_NOTE_MESSAGES = defineMessages({
  "Project info": { en: "Project info", ja: "プロジェクト情報" },
  "Release notes": { en: "Release notes", ja: "リリースノート" },
  "write release note": { en: "Write a line of the release notes", ja: "リリースノートの行を書く" },
  "kept release note line": { en: "Release note line of a removed ticket", ja: "消したチケットのリリースノートの行" },
  "Release note writers": {
    en: "Only the user and the administrator write the release notes",
    ja: "リリースノートを書けるのは利用者と管理者だけ",
  },
})
