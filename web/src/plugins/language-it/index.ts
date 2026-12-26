// イタリア語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
import type { kit } from "./kit"
import { italianPlugin } from "./plugin"
import { IT_TEXTS } from "./texts"

export const LANGUAGE_IT_PLUGIN = italianPlugin(IT_TEXTS)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
