// 常駐が利用者とログに出す文: 参加を利用者に伝える文と、ワークルームから外れたセッションに書く名前と、窓が送ってきた warning の 1 行。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { z } from "zod"
import type { CoreCatalog } from "../core/core-catalog"
import { detectLang, type Lang, translate } from "../core/i18n/i18n"
import { langOf, restoreSettings } from "../core/settings"
import { WARNINGS, type WarningLine, warning, warningLine } from "../core/warnings"
import { JOINED_MESSAGE, leftTitleIn, openChoiceIn } from "../plugins/base"
import type { Assembled } from "../store/plugin"

// 言語の設定が無いときの言語: 常駐が渡す利用者の窓の今の言語 userLang（空か、パックに無ければ英語）
export function userLangIn(catalog: CoreCatalog, userLang: string | undefined): Lang {
  return userLang ? detectLang([userLang], catalog.langTags) : "en"
}

// engine.ts の matomezuJoinedText の中身。言語は設定の言語の項目で、選んでいなければ userLang
export function joinedText(of: Assembled, settings: string, userLang: string, workroom: string): string {
  const catalog = of.catalog.core
  return translate(
    catalog.messages,
    langOf(catalog, restoreSettings(JSON.parse(settings)), userLangIn(catalog, userLang)),
    JOINED_MESSAGE,
    { name: workroom },
  )
}

// engine.ts の matomezuLeftTitle の中身: ワークルームの名前 name から外れたセッションに書く名前（作業名ではない。WorkTitle の型の JSON。言語は joinedText と同じ）
export function leftTitle(of: Assembled, settings: string, userLang: string, workroom: string): string {
  const catalog = of.catalog.core
  const room = JSON.parse(workroom) as { name: string; sessionRename?: boolean }
  return JSON.stringify(
    leftTitleIn(
      catalog,
      restoreSettings(JSON.parse(settings)),
      room.name,
      userLangIn(catalog, userLang),
      room.sessionRename,
    ),
  )
}

// engine.ts の matomezuOpenChoice の中身（{"show", "words"} の JSON。言語は joinedText と同じで、設定も userLang も無ければ字は無し）
export function openChoice(of: Assembled, settings: string, userLang: string): string {
  const catalog = of.catalog.core
  const lang = userLang ? userLangIn(catalog, userLang) : ""
  return JSON.stringify(openChoiceIn(catalog, restoreSettings(JSON.parse(settings)), lang))
}

const WindowWarningSchema = z.object({
  code: z.string(),
  plugin: z.string(),
  params: z.record(z.string(), z.string()),
})

// engine.ts の matomezuWarningLines の中身
export function windowWarningLines(warnings: string): string {
  const lines: WarningLine[] = []
  for (const raw of z.array(z.unknown()).catch([]).parse(JSON.parse(warnings))) {
    const n = WindowWarningSchema.safeParse(raw)
    if (n.success && Object.hasOwn(WARNINGS, n.data.code))
      lines.push(warningLine(warning(n.data.code as keyof typeof WARNINGS, n.data.plugin, n.data.params)))
  }
  return JSON.stringify(lines)
}
