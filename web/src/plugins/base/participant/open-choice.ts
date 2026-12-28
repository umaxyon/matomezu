// AI のプログラムの画面に、部品（matomezu が配る AI ごとのプラグイン）が出す、matomezu を開くボタン。
// ボタンを置いて押した事を行うのは部品で、出すかの設定と、ボタンと知らせの字はここが決める（常駐が部品に答える）
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { type Lang, translate } from "../../../core/i18n/i18n"
import { langOf, type Settings, userSetting } from "../../../core/settings"
import { kit } from "../kit"

export const OPEN_BUTTON = kit.defineSetting({
  id: "open-button",
  title: "Show the button that opens matomezu in the AI's app",
  help: kit.message("Show a small bird below the message box of the AI's app. It works in Claude Desktop"),
  schema: z.boolean(),
  default: true,
  userOnly: true, // 利用者が自分の画面のために決める（AI は変えられず、頼むだけ）
  proposable: true,
})

// 部品に渡す字（鍵は部品が読む名前なので、変えない）
const WORDS = {
  open: kit.message("Open matomezu"),
  beside: kit.message("Open beside the chat"),
  usual: kit.message("Open in your usual browser"),
  fronted: kit.message("The tab beside the chat is in front"),
  reopen: kit.message("Open it again"),
  reopenLoses: kit.message("Text you have not sent will be lost"),
  busy: kit.message("The AI is using the browser. Press this after it finishes"),
  failed: kit.message("Could not open matomezu"),
}

// ボタンを出すかと、ボタンと知らせの字（言語は設定の言語。選んでいなければ利用者の窓の言語 userLang。
// それも分からなければ、字は無し: 常駐は窓の言語を起動のたびに忘れるので、部品が前に覚えた字を英語で替えないように）
export function openChoiceIn(catalog: CoreCatalog, settings: Settings, userLang: Lang | "") {
  const lang = langOf(catalog, settings, userLang)
  return {
    show: userSetting(catalog, settings, OPEN_BUTTON.id) !== false,
    words: Object.fromEntries(
      lang === "" ? [] : Object.entries(WORDS).map(([name, key]) => [name, translate(catalog.messages, lang, key)]),
    ),
  }
}
