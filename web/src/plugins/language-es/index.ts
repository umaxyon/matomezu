// スペイン語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { kit } from "./kit"
import { spanishPlugin } from "./plugin"
import { ES_TEXTS } from "./texts"

export const LANGUAGE_ES_PLUGIN = spanishPlugin(ES_TEXTS)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
