// 設定の項目のコンポーネントの並び: ページの設定ならページのタイプが選んだ項目（ブックの外のページでも同じ）、ブックの設定ならブックが持つ項目（印刷プレビューのほかの組）ごとに、項目のビューのコンポーネントを出す（ビューの無い項目は出さない）。
// 変えたらすぐ、その項目だけをアクション page-update・book-update の settings に渡して書く（消すなら null）。断られたら、認可ステップが止めたならその名前を、run が文言を添えていればその文言をトーストに出す。
// 項目のコンポーネントには、選択肢ごとに書けるかを、書かずに確かめた答えで渡す（画面が持たない行を読むなどで確かめられなければ、書けるとして渡し、断りは書いたときに知らせる）。
// 認可ステップに止められているとき（ロックなど）は、並べる側が項目をまとめて押せなくするので、選択肢ごとには押せなくしない

import { NOT_SET } from "../../../core/def/setting"
import type { Book, Page } from "../../../core/schema/book"
import { NO_PAGE } from "../../../core/stage"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { useActions, usePerform, useTryPerform } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { PAGE_UPDATE } from "../pages/page-update"
import { helpOf } from "../settings/SettingRow"
import { refusalMessage } from "../utils/refusal"
import { BOOK_UPDATE, outermostSettingDefs, ownSettings, settingDefs } from "."

// 項目を持つ所: ページ（変えるページ。無ければ NO_PAGE）か、ステージエントリのブック（無ければ NO_BOOK）
export type SettingsAt = { of: "page"; page: Page | typeof NO_PAGE } | { of: "outermost"; book: Book | typeof NO_BOOK }

// only を渡せば、その id の項目だけを並べる
export function useSettingControls(at: SettingsAt, only?: readonly string[]) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const perform = usePerform()
  const tryPerform = useTryPerform()
  const { showToast } = useActions()
  const holder = at.of === "page" ? (at.page === NO_PAGE ? null : at.page) : at.book === NO_BOOK ? null : at.book
  if (!holder) return []
  const all = at.of === "page" ? settingDefs(catalog, (holder as Page).type) : outermostSettingDefs(catalog)
  const defs = all.filter(d => !only || only.includes(d.id))
  // 項目の値 settings（項目の id → 値。null は消す）を書く・書かずに確かめる
  const write = (settings: Record<string, unknown>) => {
    const done =
      at.of === "page"
        ? perform(PAGE_UPDATE.id, { settings }, { page: holder.id })
        : perform(BOOK_UPDATE.id, { settings })
    if (!done.ok)
      showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Could not be changed")) })
  }
  const probe = (settings: Record<string, unknown>) =>
    at.of === "page"
      ? tryPerform(PAGE_UPDATE.id, { settings }, { page: holder.id })
      : tryPerform(BOOK_UPDATE.id, { settings })
  const refusedOf = (id: string) => (value: unknown) => {
    const done = probe({ [id]: value })
    // 確かめられない・認可ステップが止めた（並べる側がまとめて押せなくする）ときは、選択肢ごとには押せなくしない
    if (done.ok || done.reason !== "refused") return NO_REFUSAL
    return t(refusalMessage(catalog, done, kit.message("Could not be changed")))
  }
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
        label={t(def.title)}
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
