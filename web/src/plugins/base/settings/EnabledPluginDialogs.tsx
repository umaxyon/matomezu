// 追加プラグインの有効にするとき・インストール・アンインストール・無効にするときの確かめ（Confirm）と、画面が読み直されるまで待たせるモーダル（Waiting）。値は props で受けて描くだけ
// 無効にするとき・アンインストールするときは、移る物の件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）と、止まる物も出す。待ちは、長引いたら閉じて戻れる
import { useEffect, useState } from "react"
import type { InstallOrigin, UnmetCause, UnmetDependency } from "../../../store/host-state"
import { useMessages, useT } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { Confirm, shownPlaces, Waiting } from "../dialog-host/Confirm"
import { kit } from "../kit"
import type { MovedPlace } from "../library/library-rows"
import { type Asking, type Installing, type Moving, originText, type Say, type Uninstalling } from "./enabled-plugins"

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

// 確かめられるインストール元か（ホストが自分で名指して取った物。URL と窓から送った zip は、同じ所から来たと確かめられない）
const checkable = (o: InstallOrigin) => o.kind === "path" || o.kind === "npm"

// 入っている依存先 c.plugin が動かない元の行（入れる確かめは無効の物も動くとみなすので、元が無効のことは無い）
const causeLines = (c: UnmetCause, t: Say): string[] => {
  const { plugin, dependency: needed = "", version = "", range = "" } = c
  switch (c.kind) {
    case "missing":
      return [
        t("⚠ Its dependency {plugin} is added, but {needed}, which {plugin} needs, is not. Install it too", {
          plugin,
          needed,
        }),
      ]
    case "off":
      return []
    case "version":
      return [
        t(
          "⚠ Its dependency {plugin} is added, but {needed}, which {plugin} needs, is v{version}, which does not fit {range}",
          { plugin, needed, version, range },
        ),
      ]
    case "cycle":
      return [t("⚠ Its dependency {plugin} is added, but the dependencies of {plugin} form a loop", { plugin })]
  }
}

// 入れる物の足りない依存先 u の行（依存先は入っていないことがあるので id で出す）
const unmetInstallLines = (u: UnmetDependency, t: Say): string[] => {
  const plugin = u.dependency ?? ""
  switch (u.kind) {
    case "missing":
      return [t("⚠ Its dependency {plugin} is not added. Install it too", { plugin })]
    case "off":
      return (u.causes ?? []).flatMap(c => causeLines(c, t))
    case "version":
      return [
        t("⚠ Its dependency {plugin} is v{version}, which does not fit {range}", {
          plugin,
          version: u.version ?? "",
          range: u.range ?? "",
        }),
      ]
    case "cycle":
      return [t("⚠ Its dependencies form a loop")]
  }
}

const NEWER_PAGES_MOVE =
  "Pages written by a newer version move to the unreadable folder (they come back when a newer version is installed)"

// 入っている物と入れ替えるときの行（版の比べ・有効のまま入れ替わるか・別の所から来た物か）
const replaceLines = (i: Installing, installed: string, t: Say): string[] => {
  const older = i.change === "older" ? [t("⚠ It is older than the installed {version}", { version: installed })] : []
  // 有効のまま古い版にすると、新しい版で書いたページが読めない物になる（数えるには確かめの前にコードを組むことになるので、数えない）
  if (i.keepsOn)
    return [
      ...older,
      ...(i.change === "older" ? [t(NEWER_PAGES_MOVE)] : []),
      i.change === "same"
        ? t("It installs the same version again and stays enabled")
        : t("It replaces the installed {version} and stays enabled", { version: installed }),
    ]
  const elsewhere =
    i.installed !== undefined && !i.sameOrigin
      ? i.installedOrigin && checkable(i.origin) && checkable(i.installedOrigin)
        ? [
            t("⚠ It comes from another place than the installed one"),
            t("Installed: {origin}", { origin: originText(i.installedOrigin, t) }),
            t("This: {origin}", { origin: originText(i.origin, t) }),
            t("It may be another person's plugin with the same id"),
          ]
        : [t("⚠ Where it comes from cannot be checked")]
      : []
  return [
    ...older,
    ...elsewhere,
    i.change === "same"
      ? t("It installs the same version again and is disabled again")
      : t("It replaces the installed {version} and is disabled again", { version: installed }),
  ]
}

// インストールの確かめの行（概要・入れ替える物か、有効にするまで動かないこと・足りない依存先・信頼・インストール元・止まる物・移る物・読み直すこと）
const installLines = (i: Installing, nameOf: (place: MovedPlace) => string, t: Say): string[] => [
  ...(i.description ? [i.description] : []),
  ...(i.installed !== undefined ? replaceLines(i, i.installed, t) : [t("It does not run until you enable it")]),
  ...new Set(i.unmet.flatMap(u => unmetInstallLines(u, t))), // 違う依存先の、同じ元は 1 行
  t(TRUST),
  i.installed !== undefined && i.sameOrigin
    ? t("Installation source: {origin} (the same as the installed one)", { origin: originText(i.origin, t) })
    : t("Installation source: {origin}", { origin: originText(i.origin, t) }),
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

// 追加プラグインを入れる・有効にするときの、信頼の行
const TRUST = "Caution: install only plugins you trust (added plugins too can rewrite and delete books, and more)"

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
  const tr = useT()
  const catalog = useCoreCatalog()
  const warning = useMatomezuState(s => {
    if (!p.uninstalling) return
    const prefix = `${p.uninstalling.id}:`
    for (const f of Object.values(s.folders)) {
      if (f.folderRole === "backyard" && f.lineup.some(e => e.workKey.id.startsWith(prefix))) {
        const note = catalog.backyards.get(f.backyard)?.uninstallNotice
        if (note) return note
      }
    }
    return
  })
  const { enabling, uninstalling, installing, asking, waiting } = p
  return (
    <>
      {enabling !== null && (
        <Confirm
          message={t("Enable {plugin}?", { plugin: enabling.plugin })}
          detail={[
            enabling.version,
            ...(enabling.description ? [enabling.description] : []),
            t(TRUST),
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
          detail={[...(warning ? [tr(warning)] : []), ...uninstallLines(uninstalling, p.nameOf, t)]}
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
          ok={
            installing.change === "older"
              ? t("Install the older version")
              : installing.keepsOn
                ? t("Replace the plugin")
                : t("Install")
          }
          danger={installing.change === "older"}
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
