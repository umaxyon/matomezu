// 設定画面のパーツポジションの設定カテゴリの中身: 利用者が並べ替え・隠せるスロットとメニュー、項目を隠せる右クリックのメニューを、区画ごとに見出しを付けて縦に並べる。
// 行は今の並びで、隠した物も出す（チェックを入れれば戻る）。並べ替えを許す区画は ↑↓ で 1 つずつ動かし、隠すのを許す区画はチェックで出す・隠す。
// 隠させない物（いつも出す物とそれを開く物）はチェックを出さない。並べ替え・隠せる区画は［既定に戻す］で差分を消す。
// 変えるとコマンド settings-set でパーツポジションの項目を書く（コマンドが押せないか、コントロールセンターがこの項目を変えさせなければ、どれも押せない）。
// 「パーツポジションで見る」で絞っているときは、そのプラグインの行がある区画だけを出し（区画の中は全部の行。↑↓ の動きが変わらない）、そのプラグインの行に印を付け、
// 上の札の × で全部の区画に戻す。
// 一番上に、何ができるかの 1 文と［変更する］のスイッチ。切の間は区画を隠す（変えた物は効いたまま）。入り切は覚えず、既定から変えた区画があるか、
// 「パーツポジションで見る」で絞って開いたときは入で始まる
import { useId, useState } from "react"
import type { MessageKey } from "../../../core/i18n/i18n"
import type { MappingChanges } from "../../../core/ui-mapping-changes"
import {
  type ArrangeSection,
  rowOwner,
  sectionsOwnedBy,
  withDefault,
  withHidden,
  withMoved,
} from "../../../ui/arrangement"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useArrangement, useCatalog, useInstance, useUiCatalog } from "../../../ui/store-context"
import { useAllowed } from "../../../ui/view-hooks"
import { Switch } from "../dialog-host/FormParts"
import { kit } from "../kit"
import styles from "./ArrangementPane.module.css"
import { SETTINGS_SET } from "./actions"
import { useArrangeSections } from "./arrangement-sections"
import { useCategoryFocus } from "./category-focus"
import { SETTINGS_SET_COMMAND } from "./commands"
import { usePluginTitle } from "./hooks"
import { UI_MAPPING_CHANGES } from "./ui-mapping-changes"

export function ArrangementPane() {
  const t = useMessages(kit)
  const catalog = useCatalog()
  const ui = useUiCatalog()
  const added = useInstance().added
  const { changes } = useArrangement()
  const focus = useCategoryFocus()
  // 「パーツポジションで見る」で絞っているプラグイン（Plugins の行が渡す。無ければ null）
  const plugin = focus.value
  const pluginName = usePluginTitle()
  const set = useCommand(SETTINGS_SET_COMMAND.id)
  // 書けるか: コマンドが押せ、コントロールセンターがパーツポジションの項目を変えさせないのでもない
  const writable = useAllowed(SETTINGS_SET.id, { settings: [UI_MAPPING_CHANGES.id] }).ok && set.enabled
  const all = useArrangeSections()
  const sections = plugin === null ? all : sectionsOwnedBy(all, plugin)
  const write = (next: MappingChanges) => set.run({ [UI_MAPPING_CHANGES.id]: next })
  const switchId = useId()
  const [editing, setEditing] = useState(() => plugin !== null || Object.keys(changes).length > 0)
  // 行の名前: スロットならウィジェットの名前（名乗らない追加プラグインのウィジェットは、そのプラグインの名前。W046）、メニューならコマンドの名前
  const rowTitle = (section: ArrangeSection, id: string) => {
    const key = section.entry.kind === "slot" ? ui.widgets.get(id)?.title : catalog.store.commands.get(id)?.title
    if (key) return t(key as MessageKey)
    const owner = rowOwner(id)
    return section.entry.kind === "slot" && owner !== null && added.some(p => p.id === owner) ? pluginName(owner) : id
  }
  // 持ち主の名前: 追加プラグインはその名前、ビルトインプラグインは matomezu
  const ownerOf = (id: string) => {
    const owner = rowOwner(id)
    return owner !== null && added.some(p => p.id === owner) ? pluginName(owner) : "matomezu"
  }
  return (
    <div className={styles.pane}>
      <p className={styles.about}>{t("Turn on and off, and reorder, what plugins added.")}</p>
      <div className={styles.editing}>
        <Switch id={switchId} label={t("Change the arrangement")} checked={editing} onChange={setEditing} />
        <label htmlFor={switchId}>{t("Change the arrangement")}</label>
      </div>
      {editing && plugin !== null ? (
        <p className={styles.focus}>
          <span>{t("Only {plugin}'s", { plugin: pluginName(plugin) })}</span>
          <button type="button" className={styles.unfocus} aria-label={t("Show all places")} onClick={focus.clear}>
            ×
          </button>
        </p>
      ) : null}
      {(editing ? sections : []).map(section => {
        const { arrange, title } = section.entry
        const orders = arrange !== "hide"
        const hides = arrange !== "order"
        return (
          <section key={section.id} className={styles.section} aria-label={t(title)}>
            <h4 className={styles.head}>
              <span>{t(title)}</span>
              {orders ? (
                <button
                  type="button"
                  className={styles.reset}
                  disabled={!writable || changes[section.id] === undefined}
                  onClick={() => write(withDefault(changes, section.id))}
                >
                  {t("Reset to default")}
                </button>
              ) : null}
            </h4>
            <ul className={styles.rows}>
              {section.rows.map((row, i) => {
                const name = rowTitle(section, row.id)
                const note = row.guarded && hides ? t("(cannot be hidden)") : row.hidden ? t("(hidden)") : ""
                return (
                  <li
                    key={row.id}
                    className={
                      plugin !== null && rowOwner(row.id) === plugin ? `${styles.row} ${styles.mine}` : styles.row
                    }
                  >
                    {orders ? (
                      <>
                        <button
                          type="button"
                          className={styles.move}
                          aria-label={t("Move {name} up", { name })}
                          disabled={!writable || i === 0}
                          onClick={() => write(withMoved(changes, section, row.id, -1))}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className={styles.move}
                          aria-label={t("Move {name} down", { name })}
                          disabled={!writable || i === section.rows.length - 1}
                          onClick={() => write(withMoved(changes, section, row.id, 1))}
                        >
                          ↓
                        </button>
                      </>
                    ) : null}
                    {hides ? (
                      <span className={styles.check}>
                        {row.guarded ? null : (
                          <input
                            type="checkbox"
                            aria-label={t("Show {name} in its place", { name })}
                            checked={!row.hidden}
                            disabled={!writable}
                            onChange={e => write(withHidden(changes, section.id, row.id, !e.currentTarget.checked))}
                          />
                        )}
                      </span>
                    ) : null}
                    <span className={styles.name}>{name}</span>
                    <span className={styles.owner}>
                      {ownerOf(row.id)}
                      {note}
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
