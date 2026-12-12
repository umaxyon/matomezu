// 追加プラグインの有効にするとき・インストール・アンインストール・無効にするときの確かめ（Confirm）と、画面が読み直されるまで待たせるモーダル（Waiting）。値は props で受けて描くだけ
// 無効にするとき・アンインストールするときは、移る物の件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）と、止まる物も出す。待ちは、長引いたら閉じて戻れる
import { useEffect, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { Confirm, shownPlaces, Waiting } from "../dialog-host/Confirm"
import { kit } from "../kit"
import type { MovedPlace } from "../library/library-rows"
import type { Asking, Installing, Moving, Say, Uninstalling } from "./enabled-plugins"

// 変えてから画面が読み直されるまでを待つ長さ（超えたら、待つモーダルに閉じるボタンを出す）
const WAIT_MS = 20_000

// 画面が読み直されるのを待っている事（待つモーダルの文 message と、待ちが長引いたか late）
export interface WaitingFor {
  message: string
  late: boolean
}

// 待っている事と、待ちが長引いたら late にするタイマー
export function useWaitingFor(): [WaitingFor | null, (next: WaitingFor | null) => void] {
  const [waiting, setWaiting] = useState<WaitingFor | null>(null)
  const waitingNow = waiting !== null && !waiting.late
  useEffect(() => {
    if (!waitingNow) return
    const timer = setTimeout(() => setWaiting(w => (w ? { ...w, late: true } : w)), WAIT_MS)
    return () => clearTimeout(timer)
  }, [waitingNow])
  return [waiting, setWaiting]
}

// 在る所ごとの数の行（nameOf は在る所の名前）
const placeLines = (m: Moving, nameOf: (place: MovedPlace) => string, t: Say): string[] =>
  shownPlaces(
    m.places.map(place =>
      t(
        place.book
          ? place.pages
            ? 'Book "{place}": {count} pages'
            : 'Book "{place}": {count} items'
          : place.pages
            ? 'Folder "{place}": {count} pages'
            : 'Folder "{place}": {count} items',
        { place: nameOf(place), count: place.count },
      ),
    ),
    count => t("{count} more places", { count }),
  )

// 無効にすると読めない物のフォルダへ移る物の行（件数・在る所・戻し方）
const movedLines = (a: Asking, nameOf: (place: MovedPlace) => string, t: Say): string[] => [
  t("Disabling {plugin} makes these unreadable. They move to the unreadable folder", { plugin: a.plugin }),
  t(a.pages ? "{count} pages" : "{count} items", { count: a.count }),
  ...placeLines(a, nameOf, t),
  t("Enable it again and they go back where they were"),
]

// アンインストールの確かめの行（止まる物・移る物・消える印・読み直すこと）
const uninstallLines = (u: Uninstalling, nameOf: (place: MovedPlace) => string, t: Say): string[] => [
  u.version,
  ...(u.stops.length > 0
    ? [t("Plugins that use {plugin} stop working too: {plugins}", { plugin: u.plugin, plugins: u.stops.join(", ") })]
    : []),
  ...(u.moving.count > 0
    ? [
        t(
          u.moving.pages
            ? "{count} pages move to the unreadable folder"
            : "{count} items move to the unreadable folder",
          { count: u.moving.count },
        ),
        ...placeLines(u.moving, nameOf, t),
        t("Install and enable it again and they go back where they were"),
      ]
    : []),
  ...(u.annotations > 0
    ? [
        t("{count} marks of this plugin are removed and do not come back when it is installed again", {
          count: u.annotations,
        }),
      ]
    : []),
  t("Uninstalling it reloads the screen"), // 有効でなくても、ホストは外したプラグインの組を窓に知らせ、窓は読み直す
]

// インストールの確かめの行（概要・入れ替える物か、有効にするまで動かないこと・止まる物・移る物・読み直すこと）
const installLines = (i: Installing, nameOf: (place: MovedPlace) => string, t: Say): string[] => [
  ...(i.description ? [i.description] : []),
  i.installed !== undefined
    ? t("It replaces the installed {version} and is disabled again", { version: i.installed })
    : i.linked
      ? t("It replaces the plugin added at startup and is disabled again")
      : t("It does not run until you enable it"),
  ...(i.stops.length > 0
    ? [t("Plugins that use {plugin} stop working too: {plugins}", { plugin: i.plugin, plugins: i.stops.join(", ") })]
    : []),
  ...(i.moving.count > 0
    ? [
        t(
          i.moving.pages
            ? "{count} pages move to the unreadable folder"
            : "{count} items move to the unreadable folder",
          { count: i.moving.count },
        ),
        ...placeLines(i.moving, nameOf, t),
        t("Enable it again and they go back where they were"),
      ]
    : []),
  t("Installing it reloads the screen"),
]

export function EnabledPluginDialogs(p: {
  enabling: { plugin: string; version: string; description: string | undefined } | null // 有効にするのを確かめているプラグインの、出す名前・id と版・概要
  uninstalling: Uninstalling | null
  installing: Installing | null
  asking: Asking | null // 無効にするのを確かめている事
  waiting: WaitingFor | null
  nameOf: (place: MovedPlace) => string // 移る物の在る所の名前
  onEnable: () => void
  onCancelEnable: () => void
  onUninstall: (u: Uninstalling) => void
  onCancelUninstall: () => void
  onInstall: (i: Installing) => void
  onCancelInstall: (i: Installing) => void
  onDisable: (a: Asking) => void
  onCancelDisable: () => void
  onCloseWait: () => void
}) {
  const t = useMessages(kit)
  const { enabling, uninstalling, installing, asking, waiting } = p
  return (
    <>
      {enabling !== null && (
        <Confirm
          message={t("Enable {plugin}?", { plugin: enabling.plugin })}
          detail={[
            enabling.version,
            ...(enabling.description ? [enabling.description] : []),
            t("This plugin runs with the same power as the matomezu screen. Enable only plugins you trust"),
            t("Enabling it reloads the screen"),
          ]}
          ok={t("Enable")}
          cancel={t("Do not enable")}
          onOk={p.onEnable}
          onCancel={p.onCancelEnable}
        />
      )}
      {uninstalling && (
        <Confirm
          message={t("Uninstall {plugin}?", { plugin: uninstalling.plugin })}
          detail={uninstallLines(uninstalling, p.nameOf, t)}
          ok={t("Uninstall")}
          cancel={t("Do not uninstall")}
          onOk={() => p.onUninstall(uninstalling)}
          onCancel={p.onCancelUninstall}
        />
      )}
      {installing && (
        <Confirm
          message={t('Install "{plugin}"?', { plugin: `${installing.plugin} ${installing.version}` })}
          detail={installLines(installing, p.nameOf, t)}
          ok={t("Install")}
          cancel={t("Do not install")}
          onOk={() => p.onInstall(installing)}
          onCancel={() => p.onCancelInstall(installing)}
        />
      )}
      {asking && (
        <Confirm
          message={t("Disable {plugin}?", { plugin: asking.plugin })}
          detail={[
            ...(asking.stops.length > 0
              ? [
                  t("Plugins that use {plugin} stop working too: {plugins}", {
                    plugin: asking.plugin,
                    plugins: asking.stops.join(", "),
                  }),
                ]
              : []),
            ...(asking.count > 0 ? movedLines(asking, p.nameOf, t) : []),
            t("Disabling it reloads the screen"),
          ]}
          ok={t("Disable")}
          cancel={t("Cancel")}
          onOk={() => p.onDisable(asking)}
          onCancel={p.onCancelDisable}
        />
      )}
      {waiting && (
        <Waiting
          message={waiting.message}
          detail={[t("The screen reloads when it is done")]}
          late={
            waiting.late
              ? {
                  lines: [t("It is taking longer than usual"), t("Close this and check the plugin row")],
                  action: t("Close the wait"),
                  onAction: p.onCloseWait,
                }
              : undefined
          }
        />
      )}
    </>
  )
}
