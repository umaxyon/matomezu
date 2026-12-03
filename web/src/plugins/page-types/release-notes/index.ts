// リリースノートのプラグイン: リリースノートのページのタイプと、そのプレゼンテーション（ステージに紙を置かない）と、ページを消させない認可ステップ。
// 行は、ページのブックの在るバックヤードの持ち主が、バックヤードの拡張ポイント notes で答える（lines.ts）
import { defineBuiltin } from "../../../plugin-api/builtin"
import { kit } from "./kit"
// バックヤードの拡張ポイント notes の書き足し（declare module）を、プラグインの定義と同じ型の範囲に入れる
import "./lines"
import { RELEASE_NOTES_STAY } from "./permission"
import { RELEASE_NOTES, RELEASE_NOTES_PRESENTATION } from "./release-notes"

export { RELEASE_NOTES } from "./release-notes"

export const RELEASE_NOTES_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [RELEASE_NOTES],
    presentations: [RELEASE_NOTES_PRESENTATION],
    permissions: [RELEASE_NOTES_STAY],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/release-notes:release-notes": typeof RELEASE_NOTES
  }
  interface PresentationTable {
    "@matomezu/release-notes:release-notes": typeof RELEASE_NOTES_PRESENTATION
  }
  interface PermissionTable {
    "@matomezu/release-notes:release-notes-stay": typeof RELEASE_NOTES_STAY
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
