// 星の段階評価のプラグイン: 星を並べて値の所まで塗り、下に字を置く形（rating.ts）と、その項目を変えるコマンドと字のその場の編集（commands.ts）。
// 形は使われる所を知らない。使うかはページのタイプが選ぶ
import { defineBuiltin } from "../../../plugin-api/builtin"
import {
  RATING_DRAFT,
  RATING_KEY_SCOPE,
  RATING_KEYS,
  RATING_SET,
  RATING_WRITE_CANCEL,
  RATING_WRITE_COMMIT,
  RATING_WRITE_KEY_SCOPE,
  RATING_WRITE_START,
} from "./commands"
import { kit } from "./kit"
import { RATING } from "./rating"

export const RATING_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [RATING],
    commands: [RATING_SET, RATING_WRITE_START, RATING_WRITE_COMMIT, RATING_WRITE_CANCEL],
    keys: RATING_KEYS,
    keyScopes: [RATING_KEY_SCOPE, RATING_WRITE_KEY_SCOPE],
    pluginStates: [RATING_DRAFT],
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/rating:shape-rating": typeof RATING
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface CommandTable {
    "@matomezu/rating:rating-set": typeof RATING_SET
    "@matomezu/rating:rating-write-start": typeof RATING_WRITE_START
    "@matomezu/rating:rating-write-commit": typeof RATING_WRITE_COMMIT
    "@matomezu/rating:rating-write-cancel": typeof RATING_WRITE_CANCEL
  }
  interface PluginStateTable {
    "@matomezu/rating:in-place-draft": typeof RATING_DRAFT
  }
  interface KeyScopeTable {
    "@matomezu/rating:rating": typeof RATING_KEY_SCOPE // 星の段階評価に焦点がある間のキー
    "@matomezu/rating:in-place": typeof RATING_WRITE_KEY_SCOPE // 字をその場で書いている入力Formの中のキー
  }
}
