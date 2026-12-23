// 韓国語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
import type { kit } from "./kit"
import { koreanPlugin } from "./plugin"
import { KO_TEXTS } from "./texts"

export const LANGUAGE_KO_PLUGIN = koreanPlugin(KO_TEXTS)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
