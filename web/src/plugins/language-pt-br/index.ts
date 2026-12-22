// ポルトガル語（ブラジル）のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
import type { kit } from "./kit"
import { brazilianPortuguesePlugin } from "./plugin"
import { PT_BR_TEXTS } from "./texts"

export const LANGUAGE_PT_BR_PLUGIN = brazilianPortuguesePlugin(PT_BR_TEXTS)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
