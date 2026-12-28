// 設定の項目のコンポーネントの並び: ページの設定ならページのタイプが選んだ項目（ブックの外のページでも同じ）、ブックの設定ならブックが持つ項目（印刷プレビューのほかの組）ごとに、項目のビューのコンポーネントを出す（ビューの無い項目は出さない）。
// 変えたらすぐ、その項目だけをアクション page-update・book-update の settings に渡して書く（消すなら null）。断られたら、認可ステップが止めたならその名前を、run が文言を添えていればその文言をトーストに出す。
// 項目のコンポーネントには、選択肢ごとに書けるかを、書かずに確かめた答えで渡す（画面が持たない行を読むなどで確かめられなければ、書けるとして渡し、断りは書いたときに知らせる）。
// 認可ステップに止められているとき（ロックなど）は、並べる側が項目をまとめて押せなくするので、選択肢ごとには押せなくしない

import { NOT_SET } from "../../../core/def/setting"
import type { Book, Page } from "../../../core/schema/book"
import { NO_PAGE } from "../../../core/stage"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { usePerform, useTryPerform } from "../../../ui/view-hooks"
import { BOOK_UPDATE, outermostSettingDefs, ownSettings, settingDefs } from "../book-settings"
import { useRefusalText, useToastRefused } from "../dialog-host/refusal-hooks"
import { helpOf } from "../dialog-host/SettingLine"
import { kit } from "../kit"
import { PAGE_UPDATE } from "./page-update"

// 項目を持つ所: ページ（変えるページ。無ければ NO_PAGE）か、ステージエントリのブック（無ければ NO_BOOK）
export type SettingsAt = { of: "page"; page: Page | typeof NO_PAGE } | { of: "outermost"; book: Book | typeof NO_BOOK }

// only を渡せば、その id の項目だけを並べる。labels を渡せば、その id の項目の名前を替える（訳した文）
export function useSettingControls(
  at: SettingsAt,
  only?: readonly string[],
  labels: ReadonlyMap<string, string> = new Map(),
) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const perform = usePerform()
  const tryPerform = useTryPerform()
  const toastRefused = useToastRefused()
  const refusalText = useRefusalText()
  const holder = at.of === "page" ? (at.page === NO_PAGE ? null : at.page) : at.book === NO_BOOK ? null : at.book
  if (!holder) return []
  const all = at.of === "page" ? settingDefs(catalog, (holder as Page).type) : outermostSettingDefs(catalog)
  const defs = all.filter(d => !only || only.includes(d.id))
  // 項目の値 settings（項目の id → 値。null は消す）を書く・書かずに確かめる
  const write = (settings: Record<string, unknown>) =>
    toastRefused(
      at.of === "page"
        ? perform(PAGE_UPDATE.id, { settings }, { page: holder.id })
        : perform(BOOK_UPDATE.id, { settings }),
    )
  const probe = (settings: Record<string, unknown>) =>
    at.of === "page"
      ? tryPerform(PAGE_UPDATE.id, { settings }, { page: holder.id })
      : tryPerform(BOOK_UPDATE.id, { settings })
  const refusedOf = (id: string) => (value: unknown) => refusalText(probe({ [id]: value }), "probe")
  const page = at.of === "page" ? at.page : NO_PAGE
  return defs.flatMap(def => {
    const view = ui.settingViews.get(def.id)
    if (!view) return []
    const own = ownSettings(holder)[def.id]
    const Control = view.control
    return [
      <Control
        key={def.id}
        of={at.of}
        label={labels.get(def.id) ?? t(def.title)}
        help={helpOf(def, t)}
        value={own === undefined ? NOT_SET : own}
        inherited={def.default ?? NOT_SET}
        page={page}
        refused={refusedOf(def.id)}
        onChange={(v: unknown) => write({ [def.id]: v })}
        onReset={() => write({ [def.id]: null })}
      />,
    ]
  })
}
