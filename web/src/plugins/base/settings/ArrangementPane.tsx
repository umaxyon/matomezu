// 設定画面の配置の設定カテゴリの中身: 利用者が並べ替え・隠せるスロットとメニュー、項目を隠せる右クリックのメニューを、区画ごとに見出しを付けて縦に並べる。
// 行は今の並びで、隠した物も出す（チェックを入れれば戻る）。並べ替えを許す区画は ↑↓ で 1 つずつ動かし、隠すのを許す区画はチェックで出す・隠す。
// 隠させない物（いつも出す物とそれを開く物）はチェックを出さない。並べ替え・隠せる区画は［既定に戻す］で差分を消す。
// 変えるとコマンド settings-set で配置の項目を書く（コマンドが押せないか、コントロールセンターがこの項目を変えさせなければ、どれも押せない）。
// 「配置で見る」で絞っているときは、そのプラグインの行がある区画だけを出し（区画の中は全部の行。↑↓ の動きが変わらない）、そのプラグインの行に印を付け、
// 上の札の × で全部の区画に戻す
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
import { useArrangement, useCatalog, useInstance, useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { useAllowed } from "../../../ui/view-hooks"
import { kit } from "../kit"
import styles from "./ArrangementPane.module.css"
import { SETTINGS_SET } from "./actions"
import { useArrangementFocus, useArrangeSections } from "./arrangement-focus"
import { SETTINGS_SET_COMMAND } from "./commands"
import { pluginLabel } from "./enabled-plugins"
import { UI_MAPPING_CHANGES } from "./ui-mapping-changes"

export function ArrangementPane() {
  const t = useMessages(kit)
  const catalog = useCatalog()
  const ui = useUiCatalog()
  const added = useInstance().added
  const { changes } = useArrangement()
  const names = useMatomezuState(s => s.hostPlugins?.names)
  const focus = useArrangementFocus()
  const set = useCommand(SETTINGS_SET_COMMAND.id)
  // 書けるか: コマンドが押せ、コントロールセンターが配置の項目を変えさせないのでもない
  const writable = useAllowed(SETTINGS_SET.id, { settings: [UI_MAPPING_CHANGES.id] }).ok && set.enabled
  const all = useArrangeSections()
  const sections = focus.plugin === null ? all : sectionsOwnedBy(all, focus.plugin)
  const write = (next: MappingChanges) => set.run({ [UI_MAPPING_CHANGES.id]: next })
  // 行の名前: スロットならウィジェットの名前、メニューならコマンドの名前
  const rowTitle = (section: ArrangeSection, id: string) => {
    const key = section.entry.kind === "slot" ? ui.widgets.get(id)?.title : catalog.store.commands.get(id)?.title
    return key ? t(key as MessageKey) : id
  }
  // 追加プラグイン id の名前（matomezu.json の名前。常駐がまだ知らせていなければ、名乗った名前か id）
  const pluginName = (id: string) => {
    const owner = added.find(p => p.id === id)
    return names?.[id]?.title || (owner ? pluginLabel(owner, t) : id)
  }
  // 持ち主の名前: 追加プラグインはその名前、ビルトインプラグインは matomezu
  const ownerOf = (id: string) => {
    const owner = rowOwner(id)
    return owner !== null && added.some(p => p.id === owner) ? pluginName(owner) : "matomezu"
  }
  return (
    <div className={styles.pane}>
      {focus.plugin !== null ? (
        <p className={styles.focus}>
          <span>{t("Only {plugin}'s", { plugin: pluginName(focus.plugin) })}</span>
          <button type="button" className={styles.unfocus} aria-label={t("Show all places")} onClick={focus.clear}>
            ×
          </button>
        </p>
      ) : null}
      {sections.map(section => {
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
                    className={rowOwner(row.id) === focus.plugin ? `${styles.row} ${styles.mine}` : styles.row}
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
