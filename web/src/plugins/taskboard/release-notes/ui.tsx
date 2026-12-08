import { defineWidget } from "../../../plugin-api/ui"
import { STORY_MAP_FOOTER } from "../board/slots"
import { kit } from "../kit"
import { ReleaseNotesButton } from "./ReleaseNotesButton"

// ストーリーの地図の帯に置く、［リリースノート］のボタン
export const RELEASE_NOTES_BUTTON = defineWidget({
  id: kit.name("release-notes-button"),
  slots: [STORY_MAP_FOOTER],
  view: ReleaseNotesButton,
})

// 書庫のプロジェクト情報に使う仕事鞄。小さいツリーの行でも持ち手と留め金が見える配色。
export const PROJECT_INFO_ICON = (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
    <path d="M8 8V3.5h8V8" stroke="#694432" strokeWidth="2.4" strokeLinejoin="round" />
    <rect x="1.5" y="7" width="21" height="14" rx="2" fill="#985E40" />
    <path d="M1.5 9a2 2 0 0 1 2-2h17a2 2 0 0 1 2 2v3q-10.5 5-21 0z" fill="#BC8158" />
    <rect x="10.5" y="12.5" width="3" height="4" rx=".6" fill="#FFE3A3" />
  </svg>
)
