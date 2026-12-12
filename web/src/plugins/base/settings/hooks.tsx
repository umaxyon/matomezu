// 利用者の設定のフック
import { type ReactNode, useState } from "react"
import { NO_NAME } from "../../../core/entry-titles"
import type { IfUninstalled } from "../../../core/library-settle"
import { type Settings, userSetting } from "../../../core/settings"
import type { InstalledStaged, PluginSource, Staged, Uninstalled } from "../../../store/host-state"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useInstance, useMatomezuState } from "../../../ui/store-context"
import { useAllowed, useSettings } from "../../../ui/view-hooks"
import { Notice } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { SETTINGS_SET } from "./actions"
import { SETTINGS_SET_COMMAND } from "./commands"
import { pluginLabel } from "./enabled-plugins"
import { AVATAR, lacksUserName, NO_AVATAR, USER_NAME } from "./user-settings"

// 利用者名（設定カテゴリ「全体」の項目「ユーザー名」の、空でない値。無ければ NO_NAME で、出す側が「あなた」と出す）
export function useUserName(): string | typeof NO_NAME {
  const name = userSetting(useCatalog().core, useSettings().values, USER_NAME.id)
  return typeof name === "string" && name.trim() !== "" ? name.trim() : NO_NAME
}

// アバター（利用者の設定「アバター」が指すアセットの id。無ければ NO_AVATAR）
export function useAvatar(): string | typeof NO_AVATAR {
  const id = userSetting(useCatalog().core, useSettings().values, AVATAR.id)
  return typeof id === "string" ? id : NO_AVATAR
}

// 利用者の設定を変える前の止め: guard(patch, go) は、利用者の設定を patch（項目の id → 値。null は既定に戻す。settings-set と同じ）のとおりに変えると
// ほかのホストとつなぐのに利用者名が空になる（lacksUserName）なら、go を呼ばずに「ユーザー名を入力してください」を出す。notice はその知らせ（出していなければ null）。
// 利用者の設定を変えるアクションが断るので、ビューは送る前に止める
export function useUserNameGuard(): { guard: (patch: Settings, go: () => void) => void; notice: ReactNode } {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const { values } = useSettings()
  const [told, setTold] = useState(false)
  const guard = (patch: Settings, go: () => void) => {
    const next: Record<string, unknown> = { ...values, ...patch }
    for (const [id, value] of Object.entries(patch)) if (value === null) delete next[id]
    if (lacksUserName(catalog, next)) setTold(true)
    else go()
  }
  const notice = told ? (
    <Notice message={t("Enter a user name")} close={t("Close")} onClose={() => setTold(false)} />
  ) : null
  return { guard, notice }
}

// 利用者の設定の項目 ids を変える口: 変えられるか（コマンド settings-set を行えて、コントロールセンターが ids のどれも変えさせない項目にしていないか）と、
// 変える関数 set（patch は項目の id → 値。null は既定に戻す。settings-set と同じで、1 回で書く）。変えられなければ set は何もしない
export function useChangeUserSettings(ids: readonly string[]): { canChange: boolean; set: (patch: Settings) => void } {
  const command = useCommand(SETTINGS_SET_COMMAND.id)
  const allowed = useAllowed(SETTINGS_SET.id, { settings: ids }).ok
  const canChange = command.enabled && allowed
  return {
    canChange,
    set: patch => {
      if (canChange) command.run(patch)
    },
  }
}

// 追加プラグイン id を出す名前を引く関数（matomezu.json の名前。常駐がまだ知らせていなければ、入っている物の名前か id）。
// 追加プラグインでなければ（常駐も窓も知らない id。ビルトインプラグインも）undefined
export function useAddedPluginTitle(): (id: string) => string | undefined {
  const t = useMessages(kit)
  const added = useInstance().added
  const names = useMatomezuState(s => s.hostPlugins?.names)
  return id => {
    const named = names?.[id]?.title
    if (named) return named
    const p = added.find(a => a.id === id)
    return p ? pluginLabel(p, t) : undefined
  }
}

// 追加プラグイン id を出す名前を引く関数（useAddedPluginTitle で引けなければ id）
export function usePluginTitle(): (id: string) => string {
  const title = useAddedPluginTitle()
  return id => title(id) ?? id
}

// インストールした追加プラグイン id をアンインストールしたら変わる物（移る物・止まる物・消える印の数）を、書かずにホストに数えてもらう（ホストが無いか、頼めなければ投げる）
export function useIfUninstalled(): (id: string) => Promise<IfUninstalled> {
  return useInstance().ifUninstalled
}

// インストールした追加プラグイン id のアンインストールをホストに頼む（ホストが無いか、頼めなければ投げる）
export function useUninstallPlugin(): (id: string) => Promise<Uninstalled> {
  return useInstance().uninstallPlugin
}

// 追加プラグインのインストールをホストに頼む口: 入れる元を読む・確かめた物を入れる・取りやめる（ホストが無いか、頼めなければ投げる）
export function useInstallPlugin(): {
  stagePlugin(source: PluginSource): Promise<Staged>
  installStaged(staged: string, id: string): Promise<InstalledStaged>
  unstagePlugin(staged: string): Promise<void>
} {
  const instance = useInstance()
  return {
    stagePlugin: instance.stagePlugin,
    installStaged: instance.installStaged,
    unstagePlugin: instance.unstagePlugin,
  }
}
