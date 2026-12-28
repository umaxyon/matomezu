// 利用者の設定: 利用者の設定の項目の id → 値。ブックのデータではなく、変えるのは対象 settings のアクション（使えるかはコントロールセンターが決める）。
// 項目はプラグインの userSettings が持つ（core/def/setting.ts）。機能台帳に無い項目・今の形に合わない値も捨てずに残し（プラグインを戻せばまた効く）、読むときに形に合わなければ既定を使う
import { z } from "zod"
import type { CoreCatalog } from "./core-catalog"
import type { SettingDef, SettingOwner, SettingRole } from "./def/setting"
import type { Lang } from "./i18n/i18n"
import { type KeyChanges, readKeyChanges } from "./keys"
import { type MappingChanges, readMappingChanges, withoutPluginsIn } from "./ui-mapping-changes"

export type Settings = Readonly<Record<string, unknown>>
export const NO_SETTINGS: Settings = {}

// 残しておいた設定（外から来る値）を読む。項目の id → 値の形でなければ、何も持たない
export function restoreSettings(saved: unknown): Settings {
  const parsed = z.record(z.string(), z.unknown()).safeParse(saved)
  return parsed.success ? parsed.data : NO_SETTINGS
}

// 項目の値の形（of の項目として機能台帳から組み立てた形か、schema）
export const settingSchema = (catalog: CoreCatalog, def: SettingDef, of: SettingOwner): z.ZodType =>
  def.describe?.(catalog, of) ?? def.schema

// 利用者の設定の項目 id の値。値が無いか形に合わなければ既定（既定も無い・機能台帳に無い項目なら undefined）
export function userSetting(catalog: CoreCatalog, settings: Settings, id: string): unknown {
  const def = catalog.userSettings.get(id)
  if (!def) return undefined
  if (!(id in settings)) return def.default
  const ofCatalog = settingValues.get(catalog) ?? new WeakMap<Settings, Map<string, unknown>>()
  settingValues.set(catalog, ofCatalog)
  const values = ofCatalog.get(settings) ?? new Map<string, unknown>()
  ofCatalog.set(settings, values)
  if (values.has(id)) return values.get(id)
  const parsed = settingSchema(catalog, def, "user").safeParse(settings[id])
  const value = parsed.success ? parsed.data : def.default
  values.set(id, value)
  return value
}
// 機能台帳 → 設定 → 項目の id → 確かめた値（同じ機能台帳と設定では、確かめた値を覚えて使う）
const settingValues = new WeakMap<CoreCatalog, WeakMap<Settings, Map<string, unknown>>>()

const byRole = (catalog: CoreCatalog, settings: Settings, role: SettingRole): unknown => {
  const def = catalog.roles.get(role)
  return def ? userSetting(catalog, settings, def.id) : undefined
}

// 言語を選んでいるか: role が lang の項目に値が在る（機能台帳に無い言語パックの値も、選んだ物として残す）
export function langChosen(catalog: CoreCatalog, settings: Settings): boolean {
  const def = catalog.roles.get("lang")
  return def !== undefined && def.id in settings
}

// 今の言語: role が lang の項目が選んだ言語パックの言語。選んでいない・使えなければ fallback（インスタンスを作ったときに決めた言語）
export function langOf(catalog: CoreCatalog, settings: Settings, fallback: Lang): Lang {
  const pack = byRole(catalog, settings, "lang")
  return (typeof pack === "string" ? catalog.languagePacks.get(pack)?.lang : undefined) ?? fallback
}

// 今のスキン: role が skin の項目の値（スキンの id か、OS の明暗に合わせる "auto"）。無ければ "auto"
export function skinOf(catalog: CoreCatalog, settings: Settings): string {
  const skin = byRole(catalog, settings, "skin")
  return typeof skin === "string" ? skin : "auto"
}

// キーバインドの、利用者の変更: role が keys の項目の値。無ければ変更なし
export function keyChangesOf(catalog: CoreCatalog, settings: Settings): KeyChanges {
  return readKeyChanges(byRole(catalog, settings, "keys"))
}

// 参加者が「生きている」とする長さ（ミリ秒）: role が participant-alive の項目の値（分の数。形に合わない値は項目の既定）。項目が無いか数でなければ 0（誰も生きていない）
export function participantAliveMs(catalog: CoreCatalog, settings: Settings): number {
  const minutes = Number(byRole(catalog, settings, "participant-alive"))
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : 0
}

// 無効の（利用者が有効にしていない）追加プラグインの id の集合: 追加プラグイン added のうち、role が enabled-plugins の項目の値（形に合わない値は無し）に無い物。
// ビルトインプラグインは追加プラグインに含めないので、いつも有効
export function disabledPluginsOf(
  catalog: CoreCatalog,
  settings: Settings,
  added: readonly string[],
): ReadonlySet<string> {
  const value = byRole(catalog, settings, "enabled-plugins")
  const enabled = new Set(Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [])
  return new Set(added.filter(id => !enabled.has(id)))
}

// 利用者の UI マッピングの差分: role が ui-mapping-changes の項目の値（形に合わない所は無いものとする。項目が無ければ空）
export const uiMappingChangesOf = (catalog: CoreCatalog, settings: Settings): MappingChanges =>
  readMappingChanges(byRole(catalog, settings, "ui-mapping-changes"))

// 追加プラグイン ids を無効に戻した設定: role が enabled-plugins の項目の値から ids を外した物。uninstalled なら、role が ui-mapping-changes の項目の値からも
// ids の持つスロット・メニューと、ids の物の id を消す（無効に戻すだけなら残す。有効に戻せばまた効く）。何も変わらなければ undefined。
// 常駐が、入れ直した追加プラグイン（新しいコードは利用者がまだ許していない）・組めなかった追加プラグイン・アンインストールした追加プラグインに使う
export function settingsWithPluginsOff(
  catalog: CoreCatalog,
  settings: Settings,
  ids: readonly string[],
  uninstalled = false,
): Settings | undefined {
  let out = settings
  const enabled = catalog.roles.get("enabled-plugins")
  const value = enabled ? userSetting(catalog, settings, enabled.id) : undefined
  if (enabled && Array.isArray(value) && value.some(v => ids.includes(v)))
    out = { ...out, [enabled.id]: value.filter(v => !ids.includes(v)) }
  const mapping = catalog.roles.get("ui-mapping-changes")
  if (uninstalled && mapping) {
    const changes = uiMappingChangesOf(catalog, settings)
    const kept = withoutPluginsIn(changes, ids)
    if (JSON.stringify(kept) !== JSON.stringify(changes)) out = { ...out, [mapping.id]: kept }
  }
  return out === settings ? undefined : out
}

// UI マッピングの差分を消した設定: role が ui-mapping-changes の項目を除く（既定の UI マッピングに戻る）。項目が無いか空なら undefined。
// 利用者がこのマシンのコマンド（matomezu reset-ui-mapping）で頼み、常駐が書く
export function settingsWithMappingChangesCleared(catalog: CoreCatalog, settings: Settings): Settings | undefined {
  const mapping = catalog.roles.get("ui-mapping-changes")
  if (!mapping || !(mapping.id in settings)) return undefined
  const value = settings[mapping.id]
  if (value !== null && typeof value === "object" && Object.keys(value).length === 0) return undefined
  const { [mapping.id]: _, ...rest } = settings
  return rest
}

// ほかのホストとつなぐか: role が connect-hosts の項目の値が true（項目が無ければつながない）
export function connectHostsOn(catalog: CoreCatalog, settings: Settings): boolean {
  return byRole(catalog, settings, "connect-hosts") === true
}

// LAN のほかのマシンのブラウザから画面を使うか: role が lan-screen の項目の値が true（項目が無ければ使わない）
export function lanScreenOn(catalog: CoreCatalog, settings: Settings): boolean {
  return byRole(catalog, settings, "lan-screen") === true
}

// ホスト名: role が host-name の項目の、空でない値（無ければ undefined。読む側が OS のホスト名を使う）
export function hostNameOf(catalog: CoreCatalog, settings: Settings): string | undefined {
  const name = byRole(catalog, settings, "host-name")
  return typeof name === "string" && name.trim() !== "" ? name.trim() : undefined
}

// 利用者名: role が user-name の項目の、空白を除いた値（無ければ空）。ほかのホストに見せる
export function userNameOf(catalog: CoreCatalog, settings: Settings): string {
  const name = byRole(catalog, settings, "user-name")
  return typeof name === "string" ? name.trim() : ""
}

// アバター: role が avatar の項目の値が指すアセットの id（項目の assetsOf が答える。無ければ空）。ほかのホストに見せる
export function avatarOf(catalog: CoreCatalog, settings: Settings): string {
  const def = catalog.roles.get("avatar")
  if (!def?.assetsOf) return ""
  try {
    return def.assetsOf(userSetting(catalog, settings, def.id))[0] ?? ""
  } catch {
    return ""
  }
}

// AI 用ホストリストに載せる、このホストのワークルーム: 全部（all）か、様子が最近変わった物だけ（recent）。role が listed-workrooms の項目の値（無いか形に合わなければ all）
export const LISTED_WORKROOMS = ["all", "recent"] as const
export function listedWorkroomsOf(catalog: CoreCatalog, settings: Settings): (typeof LISTED_WORKROOMS)[number] {
  return byRole(catalog, settings, "listed-workrooms") === "recent" ? "recent" : "all"
}

// 実行ログが入か: role が developer-log の項目の値が true（項目が無ければ入でない）
export function developerLogOn(catalog: CoreCatalog, settings: Settings): boolean {
  return byRole(catalog, settings, "developer-log") === true
}

// 常駐が新しい版を自分で確かめるか: role が update-check の項目の値が true（項目が無ければ確かめない）
export function updateCheckOn(catalog: CoreCatalog, settings: Settings): boolean {
  return byRole(catalog, settings, "update-check") === true
}

// 参加者に、起こす知らせを渡せる matomezu watch がつながっているか（常駐だけが知り、画面は常駐から受ける）: reaches（つながっている）・none（つながっていない。生きているかは時刻で決める）・
// lost（つながっていた通り道が切れて戻らない）・ended（会話が終わった。もう戻らない）。lost と ended は、時刻を見ずに生きていない
export const WAKE_REACH = ["reaches", "none", "lost", "ended"] as const
export type WakeReach = (typeof WAKE_REACH)[number]
// 常駐が参加者の様子に載せる通り道の値（none は省いて送る）
export type LiveWake = Exclude<WakeReach, "none">

// 参加者の、生きているかを決める様子: 最後に呼ばれた時刻 calledAt（無ければ呼ばれていない）と、起こす知らせを渡せる matomezu watch がつながっているか
export type ParticipantPresence = { calledAt: string | undefined; wake: WakeReach }

// 参加者が時点 nowMs で生きているか: 起こす知らせを渡せる matomezu watch がつながっているか、最後に呼ばれてから有効時間の設定以内。画面もホスト（エンジン経由）もこれで決める
export function isParticipantAlive(
  catalog: CoreCatalog,
  settings: Settings,
  presence: ParticipantPresence,
  nowMs: number,
): boolean {
  if (presence.wake === "reaches") return true
  if (presence.wake !== "none") return false
  const until = participantLapsesAt(catalog, settings, presence.calledAt)
  return until !== undefined && nowMs < until
}

// 最後に呼ばれた時刻 calledAt から有効時間が過ぎる時点（ミリ秒。呼ばれていないか読めない時刻なら undefined）
export function participantLapsesAt(
  catalog: CoreCatalog,
  settings: Settings,
  calledAt: string | undefined,
): number | undefined {
  if (!calledAt) return undefined
  const at = Date.parse(calledAt)
  return Number.isNaN(at) ? undefined : at + participantAliveMs(catalog, settings)
}

// ビジターの窓に渡す設定: 残した設定 settings のうち、ビジターの窓に値を渡す項目（shownToVisitors）の値だけ（既定は、窓が自分で埋める）
export function visitorSettings(catalog: CoreCatalog, settings: Settings): Settings {
  return Object.fromEntries(Object.entries(settings).filter(([id]) => catalog.userSettings.get(id)?.shownToVisitors))
}

// AI に見せる設定: 機能台帳にある、利用者だけが変える項目でない項目の値（値が無いか形に合わなければ既定。既定も無ければ出さない）
export function aiSettings(catalog: CoreCatalog, settings: Settings): Settings {
  return Object.fromEntries(
    [...catalog.userSettings.values()]
      .filter(d => !d.userOnly)
      .flatMap(d => {
        const value = userSetting(catalog, settings, d.id)
        return value === undefined ? [] : [[d.id, value]]
      }),
  )
}
