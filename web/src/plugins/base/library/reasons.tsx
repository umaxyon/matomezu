// 読めない物が読めない訳の短い言葉と、訳ごとに利用者がする事の帯（読めない物のフォルダの一覧と、移ったときの知らせが共に使う）
import type { MovedCode } from "../../../core/folders"
import { splitId } from "../../../core/names"
import { useMessages } from "../../../ui/i18n"
import { useInstance, useMatomezuState } from "../../../ui/store-context"
import { useUserSetting } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { ENABLED_PLUGINS } from "../settings/enabled-plugins"
import { useAddedPluginTitle, usePluginTitle } from "../settings/hooks"
import { NO_TYPE } from "./library-rows"

// 読めない訳: 形が合わない（W005・W028）・決まりに合わない（W006・W029）・プラグインがデータより古い（W041）。どれも原因の定義のプラグイン owners（core/unreadable-owners.ts。分からなければ空）を持つ。
// 持ち主の分からないタイプ（W027）・タイプのプラグイン plugin が
// 無効（入れてあり、有効の設定が切ってある）・動いていない（入れてあり有効だが、依存先が足りない・立つときに読めずに外した・そのタイプを持たない）・入っていない（W027）
export type Reason =
  | { word: "shape" | "rules" | "older"; owners: readonly string[] }
  | { word: "unowned" }
  | { word: PluginWord; plugin: string }
type PluginWord = "disabled" | "stopped" | "absent"

// 訳の番号 code と無いタイプ type（無ければ NO_TYPE）と原因の定義のプラグイン owners の読めない訳。added は入れた追加プラグインの id、dropped は立つときに読めずに外した追加プラグインの id
// （有効の設定に関わらず有効にできないので、動いていない）、enabled は有効の設定の値。W027 は owners でなく type で決める
// （常駐の owners は、利用者が無効にしたプラグインを除くため）
export function reasonOf(
  code: MovedCode,
  type: string,
  owners: readonly string[],
  plugins: { added: readonly string[]; dropped: readonly string[] },
  enabled: readonly string[],
): Reason {
  if (code === "W005" || code === "W028") return { word: "shape", owners }
  if (code === "W006" || code === "W029") return { word: "rules", owners }
  if (code === "W041") return { word: "older", owners }
  if (type === NO_TYPE) return { word: "unowned" }
  const plugin = splitId(type).owner
  if (plugin === null) return { word: "unowned" }
  if (plugins.dropped.includes(plugin)) return { word: "stopped", plugin }
  if (!plugins.added.includes(plugin)) return { word: "absent", plugin }
  return { word: enabled.includes(plugin) ? "stopped" : "disabled", plugin }
}

// 帯の 1 行: プラグイン plugin の物が、訳 word で count 件
export interface PluginGuide {
  word: PluginWord
  plugin: string
  count: number
}

const WORD_ORDER: readonly PluginWord[] = ["disabled", "stopped", "absent"]

// 読めない訳と件数の並びから、プラグインごとの帯の行（無効・動いていない・入っていないの順、同じ訳では件数の多い順）。プラグインの分かる訳の物だけ
export function pluginGuidesOf(items: readonly { reason: Reason; count: number }[]): PluginGuide[] {
  const guides = new Map<string, PluginGuide>()
  for (const { reason, count } of items) {
    if (!("plugin" in reason)) continue
    const guide = guides.get(reason.plugin)
    if (guide) guide.count += count
    else guides.set(reason.plugin, { word: reason.word, plugin: reason.plugin, count })
  }
  return [...guides.values()].sort(
    (a, b) => WORD_ORDER.indexOf(a.word) - WORD_ORDER.indexOf(b.word) || b.count - a.count,
  )
}

// 読めない訳を引く関数（今の入れた追加プラグインと有効の設定で決める）
export function useReasonOf(): (code: MovedCode, type: string, owners: readonly string[]) => Reason {
  const added = useInstance().added
  const dropped = useMatomezuState(s => s.hostPlugins?.problems?.dropped)
  const enabled = useUserSetting(ENABLED_PLUGINS.id) as readonly string[]
  const plugins = {
    added: added.map(p => p.id),
    dropped: (dropped ?? []).flatMap(d => (d.id === undefined ? [] : [d.id])),
  }
  return (code, type, owners) => reasonOf(code, type, owners, plugins, enabled)
}

// 読めない訳の短い言葉を返す関数
export function useReasonText(): (reason: Reason) => string {
  const t = useMessages(kit)
  const title = usePluginTitle()
  const addedTitle = useAddedPluginTitle()
  // 添えるのは追加プラグインの名前だけ（ビルトインプラグインは利用者が入れ直す・戻す物でなく、多くは名前も持たない）
  const titles = (owners: readonly string[]) => owners.flatMap(id => addedTitle(id) ?? []).join(t("List separator"))
  return reason => {
    switch (reason.word) {
      case "shape": {
        const plugins = titles(reason.owners)
        return plugins === "" ? t("Its shape does not fit") : t("Its shape does not fit: {plugins}", { plugins })
      }
      case "rules": {
        const plugins = titles(reason.owners)
        return plugins === "" ? t("It breaks the rules") : t("It breaks the rules: {plugins}", { plugins })
      }
      case "older": {
        const plugins = titles(reason.owners)
        return plugins === ""
          ? t("The plugin is older than the data")
          : t("The plugin is older than the data: {plugins}", { plugins })
      }
      case "unowned":
        return t("No plugin for it")
      case "disabled":
        return t("The plugin is disabled: {plugin}", { plugin: title(reason.plugin) })
      case "stopped":
        return t("The plugin is not working: {plugin}", { plugin: title(reason.plugin) })
      case "absent":
        return t("The plugin is not added: {plugin}", { plugin: title(reason.plugin) })
    }
  }
}
