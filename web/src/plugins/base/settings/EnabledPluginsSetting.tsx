// 追加プラグインの有効・無効（利用者の設定の項目 enabled-plugins）のビュー: 入れた追加プラグインごとの行に、有効のスイッチと、プラグインが名乗った名前（無ければ id）・id と版（v を付ける。常駐がまだ知らせていなければ出さない）・概要。
// 無効にするとき、そのプラグインが無いと読めなくなる物が在れば、件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）を出して確かめる。
// 行の概要の下に、そのプラグインの問題を 1 行ずつ出す（描く所が止まった・読めない物のフォルダにある物［開く］・定義の一部が効いていない。無効の行には常駐の数えた問題を出さない）。
// 立つときに読めずに外した追加プラグインは、押せないスイッチの行にする（enabled-plugins.ts の droppedRowsOf）。
// 有効にするときは、名前・id と版・概要と、画面と同じ力で動くことを出して確かめる（リンクした追加プラグインも。開発中を装って確かめを飛ばさせない）
// 有効で、配置に出る物を持つ行には［配置で見る］を出し、押すと配置の設定カテゴリへ、そのプラグインの物がある区画だけに絞って移る。
// 保管庫フォルダに入れた物の行には、状態（有効・無効・立つときに読めずに外した）に関わらず［アンインストール］を出す（リンクした物は CLI で外すので出さない）。
// 押したら、止まる物・移る物・消える印の数をホストに数えてもらって確かめる

import { useState } from "react"
import { BROKEN } from "../../../core/folders"
import { currentScreen } from "../../../core/window"
import type { UnmetDependency } from "../../../store/host-state"
import { sectionsOwnedBy } from "../../../ui/arrangement"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { useInstance, useLayoutWarnings, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { DIALOG_CLOSE } from "../dialog-host"
import { Confirm, shownPlaces } from "../dialog-host/Confirm"
import { rowClass, Section } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useMovedIfOff, useNameOf, useReadNaming } from "../library/hooks"
import { type MovedPlace, movedPlacesOf } from "../library/library-rows"
import { LIBRARY_SCREEN, LIBRARY_UNREADABLE_OPEN } from "../library/screen"
import { settingOr } from "../utils/setting-or"
import { usePutViewInside } from "../window/views-inside-hooks"
import { useArrangementFocus, useArrangeSections } from "./arrangement-focus"
import styles from "./EnabledPluginsSetting.module.css"
import {
  droppedRowsOf,
  pluginLabel,
  type RowProblems,
  rowProblemsOf,
  windowWarnedOf,
  withPluginEnabled,
} from "./enabled-plugins"

// 問題の 1 行: 文 text と、読めない物のフォルダを開くボタンを添えるか
interface Problem {
  text: string
  open?: true
}

// 値が無いときの有効なプラグイン（無し）
const NO_PLUGINS: readonly string[] = []

// 移る物: 在る所 places の物（合わせて count 件。pages はどれもページか）
interface Moving {
  places: readonly MovedPlace[]
  count: number
  pages: boolean
}

// アンインストールを確かめている事: 入れた追加プラグイン id（出す名前 plugin・id と版 version）をアンインストールすると、プラグイン stops（出す名前）が止まり、
// moving が読めない物のフォルダへ移り、印 annotations 件が消える。on は今動いているか（画面を読み直す）
interface Uninstalling {
  id: string
  plugin: string
  version: string
  stops: readonly string[]
  moving: Moving
  annotations: number
  on: boolean
}

// 確かめている事: 設定を next に変えると、moving が読めない物のフォルダへ移り、プラグイン stops（出す名前）が止まる
interface Asking extends Moving {
  plugin: string
  next: readonly string[]
  stops: readonly string[]
}

export function EnabledPluginsSetting({ label, value, onChange }: UserSettingControlProps<readonly string[]>) {
  const t = useMessages(kit)
  const added = useInstance().added
  const enabled = settingOr(value, NO_PLUGINS)
  const versions = useMatomezuState(s => s.hostPlugins?.versions)
  // 追加プラグインの名前と概要（matomezu.json から。常駐がまだ知らせていなければ id だけ）
  const names = useMatomezuState(s => s.hostPlugins?.names)
  // プラグイン id の行に出す id と版（版を常駐がまだ知らせていなければ id だけ）
  const versionOf = (id: string, version: string | undefined) =>
    version === undefined ? id : t("{id} v{version}", { id, version })
  const movedIfOff = useMovedIfOff()
  const read = useReadState()
  const naming = useReadNaming()
  const nameOf = useNameOf()
  const { showToast } = useActions()
  const instance = useInstance()
  // 保管庫フォルダに入れた追加プラグインの id
  const installed = useMatomezuState(s => s.hostPlugins?.installed)
  const [uninstalling, setUninstalling] = useState<Uninstalling | null>(null)
  const sections = useArrangeSections()
  const focus = useArrangementFocus()
  const [asking, setAsking] = useState<Asking | null>(null)
  // 有効にするのを確かめている追加プラグインの id
  const [enabling, setEnabling] = useState<string | null>(null)
  // プラグインの問題（行の概要の下に 1 つずつ並べる）: この窓で描く所が止まった
  const stopped = useMatomezuState(s => s.stoppedPlugins)
  const hostProblems = useMatomezuState(s => s.hostPlugins?.problems)
  const unreadable = useMatomezuState(s => s.unreadableFolder)
  const layoutWarnings = useLayoutWarnings()
  const own = windowWarnedOf(layoutWarnings)
  // 追加プラグイン id を出す名前（matomezu.json の名前。常駐がまだ知らせていなければ、入っている物の名前か id）
  const labelOf = (id: string) => {
    const named = names?.[id]?.title
    if (named) return named
    const p = added.find(a => a.id === id)
    return p ? pluginLabel(p, t) : id
  }
  // 足りない依存先 1 つの行
  const unmetLine = (u: UnmetDependency): Problem => {
    const plugin = labelOf(u.dependency ?? "")
    switch (u.kind) {
      case "missing":
        return { text: t("⚠ Not working: its dependency {plugin} is not added", { plugin }) }
      case "off":
        return { text: t("⚠ Not working: its dependency {plugin} is off", { plugin }) }
      case "version":
        return {
          text: t("⚠ Not working: its dependency {plugin} is v{version}, which does not fit {range}", {
            plugin,
            version: u.version ?? "",
            range: u.range ?? "",
          }),
        }
      case "cycle":
        return { text: t("⚠ Not working: its dependencies form a loop") }
    }
  }
  // 常駐が数えた問題の行（足りない依存先・読めない物のフォルダにある物・定義の一部が効いていない）
  const hostLines = ({ unreadable: count, warned, unmet, failed }: RowProblems): Problem[] => [
    ...(failed ? [{ text: t("⚠ It could not be turned on. Tell its maker. Ask the AI for the reason") }] : []),
    ...unmet.map(unmetLine),
    ...(count
      ? [
          {
            text: t(
              count.pages
                ? "⚠ {count} pages of this plugin are in the unreadable folder"
                : "⚠ {count} items of this plugin are in the unreadable folder",
              { count: count.count },
            ),
            open: true as const,
          },
        ]
      : []),
    ...(warned ? [{ text: t("⚠ Some of its definitions do not work. Ask the AI for details") }] : []),
  ]
  const problemsOf = (id: string): readonly Problem[] => [
    ...(stopped.has(id)
      ? [{ text: t("⚠ An error occurred while drawing on this screen (it goes away when you reload)") }]
      : []),
    ...(enabled.includes(id) ? hostLines(rowProblemsOf(id, hostProblems, unreadable, own)) : []),
  ]
  const dropped = droppedRowsOf(
    hostProblems,
    added.map(p => p.id),
  )
  // 読めない物のフォルダを開く（設定のダイアログを閉じ、コントロールセンターなど、書庫の画面を中に描くスクリーンの上なら、その画面を出す値を入れてから。UnreadableNotice と同じ）
  const runOpen = useCommand(LIBRARY_UNREADABLE_OPEN.id).run
  const putInside = usePutViewInside(LIBRARY_SCREEN.id)
  const current = useMatomezuState(s => currentScreen(s.window).def)
  const closeDialog = useCommand(DIALOG_CLOSE.id).run
  // 設定のダイアログは閉じてから開く（読めない物のフォルダが後ろに隠れない）
  const openUnreadable = () => {
    closeDialog()
    putInside(current)
    runOpen()
  }
  // 問題の行（ボタンは行のスイッチを押さない）
  const problemLines = (problems: readonly Problem[]) =>
    problems.map(problem => (
      <small key={problem.text} className={styles.problem}>
        {problem.text}
        {problem.open ? (
          <>
            {" "}
            <button
              type="button"
              className={styles.open}
              onClick={e => {
                e.preventDefault()
                e.stopPropagation()
                openUnreadable()
              }}
            >
              {t("Open the unreadable folder from a plugin row")}
            </button>
          </>
        ) : null}
      </small>
    ))
  // プラグイン id の有効を on にする。無効にするときは、移る物と止まる物（それを依存先にする、動いているプラグイン）を数えてもらい、どちらかが在れば確かめる
  // （形に合わない読めない物のフォルダなら何も移らないので、0 件と同じ）
  const change = async (id: string, on: boolean) => {
    const next = withPluginEnabled(enabled, id, on)
    if (on) return setEnabling(id)
    let ifOff: Awaited<ReturnType<typeof movedIfOff>>
    try {
      ifOff = await movedIfOff([id])
    } catch {
      showToast({ kind: "warn", message: kit.message("Could not check what will move") })
      return
    }
    const moving = movingOf(ifOff.moved)
    if (moving.count === 0 && ifOff.stops.length === 0) return onChange(next)
    setAsking({ plugin: labelOf(id), next, ...moving, stops: ifOff.stops.map(labelOf) })
  }
  // 移る物 moved の、在る所ごとの数
  const movingOf = (moved: Awaited<ReturnType<typeof movedIfOff>>["moved"]): Moving => {
    const list = moved === BROKEN ? [] : moved
    return {
      places: movedPlacesOf(list, read(), naming()),
      count: list.length,
      pages: list.every(m => m.kind === "page"),
    }
  }
  // 入れた追加プラグイン id（出す名前 plugin）のアンインストールを確かめる。止まる物・移る物・消える印をホストに数えてもらう
  const askUninstall = async (id: string, plugin: string) => {
    let ifUninstalled: Awaited<ReturnType<typeof instance.ifUninstalled>>
    try {
      ifUninstalled = await instance.ifUninstalled(id)
    } catch {
      showToast({ kind: "warn", message: kit.message("Could not check what will move") })
      return
    }
    setUninstalling({
      id,
      plugin,
      version: versionOf(id, versions?.[id]),
      stops: ifUninstalled.stops.map(labelOf),
      moving: movingOf(ifUninstalled.moved),
      annotations: ifUninstalled.annotations,
      on: enabled.includes(id),
    })
  }
  const uninstall = async (id: string) => {
    setUninstalling(null)
    const refused = () =>
      showToast({ kind: "warn", message: kit.message("Could not uninstall. Ask the AI for the reason") })
    try {
      if ((await instance.uninstallPlugin(id)).state === "refused") refused()
    } catch {
      refused()
    }
  }
  // 行の［配置で見る］（有効で、配置に出る物を持つ物だけ。行のスイッチを押さない）
  const arrangeButton = (id: string) =>
    enabled.includes(id) && sectionsOwnedBy(sections, id).length > 0 ? (
      <button
        type="button"
        className={styles.open}
        aria-label={t("Show in Arrangement")}
        onClick={e => {
          e.preventDefault()
          e.stopPropagation()
          focus.show(id)
        }}
      >
        {t("Show in Arrangement")}
      </button>
    ) : null
  // 行の［アンインストール］（行のスイッチを押さない。行の label の文を名前にしない）
  const uninstallButton = (id: string, plugin: string) => (
    <button
      type="button"
      className={styles.open}
      aria-label={t("Uninstall from a plugin row")}
      onClick={e => {
        e.preventDefault()
        e.stopPropagation()
        void askUninstall(id, plugin)
      }}
    >
      {t("Uninstall from a plugin row")}
    </button>
  )
  // 行のボタンの 1 行（［配置で見る］［アンインストール］。どちらも無ければ出さない）
  const rowButtons = (id: string) => {
    const arrange = arrangeButton(id)
    const removable = installed?.includes(id) ?? false
    return arrange || removable ? (
      <span className={styles.buttons}>
        {arrange}
        {removable ? uninstallButton(id, labelOf(id)) : null}
      </span>
    ) : null
  }
  // 在る所ごとの数の行
  const placeLines = (m: Moving): string[] =>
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
  const movedLines = (a: Asking): string[] => [
    t("Disabling {plugin} makes these unreadable. They move to the unreadable folder", { plugin: a.plugin }),
    t(a.pages ? "{count} pages" : "{count} items", { count: a.count }),
    ...placeLines(a),
    t("Enable it again and they go back where they were"),
  ]
  // アンインストールの確かめの行（止まる物・移る物・消える印・読み直すか）
  const uninstallLines = (u: Uninstalling): string[] => [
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
          ...placeLines(u.moving),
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
    ...(u.on ? [t("Uninstalling it reloads the screen")] : []),
  ]
  return (
    <Section title={label}>
      {added.length === 0 && dropped.length === 0 ? <p>{t("No added plugins")}</p> : null}
      {added.map(p => (
        <label key={p.id} className={`${rowClass} ${styles.row}`}>
          <input type="checkbox" checked={enabled.includes(p.id)} onChange={e => void change(p.id, e.target.checked)} />
          <span>
            {names?.[p.id] ? <strong>{names[p.id]?.title} </strong> : null}
            <small>{versionOf(p.id, versions?.[p.id])}</small>
            {names?.[p.id]?.description ? (
              <>
                <br />
                <small>{names[p.id]?.description}</small>
              </>
            ) : null}
            {rowButtons(p.id)}
            {problemLines(problemsOf(p.id))}
          </span>
        </label>
      ))}
      {dropped.map((d, i) => (
        // 外した物は id が無いか重なりうるので、並びの順で見分ける
        // biome-ignore lint/suspicious/noArrayIndexKey: 外した物の並びは、窓を開いている間は変わらない
        <label key={i} className={`${rowClass} ${styles.row}`}>
          <input type="checkbox" checked={false} disabled />
          <span>
            <small>{d.folder === null ? d.name : t("{name} ({folder})", { name: d.name, folder: d.folder })}</small>
            {d.uninstall !== null ? (
              <span className={styles.buttons}>{uninstallButton(d.uninstall, d.name)}</span>
            ) : null}
            {problemLines([
              { text: t("⚠ It could not be read at startup, so it was removed") },
              ...(d.counted === null
                ? []
                : hostLines({ ...rowProblemsOf(d.counted, hostProblems, unreadable, []), warned: false })),
            ])}
          </span>
        </label>
      ))}
      {enabling !== null && (
        <Confirm
          message={t("Enable {plugin}?", { plugin: labelOf(enabling) })}
          detail={[
            versionOf(enabling, versions?.[enabling]),
            ...(names?.[enabling]?.description ? [names[enabling]?.description as string] : []),
            t("This plugin runs with the same power as the matomezu screen. Enable only plugins you trust"),
            t("Enabling it reloads the screen"),
          ]}
          ok={t("Enable")}
          cancel={t("Do not enable")}
          onOk={() => {
            const id = enabling
            setEnabling(null)
            onChange(withPluginEnabled(enabled, id, true))
          }}
          onCancel={() => setEnabling(null)}
        />
      )}
      {uninstalling && (
        <Confirm
          message={t("Uninstall {plugin}?", { plugin: uninstalling.plugin })}
          detail={uninstallLines(uninstalling)}
          ok={t("Uninstall")}
          cancel={t("Do not uninstall")}
          onOk={() => void uninstall(uninstalling.id)}
          onCancel={() => setUninstalling(null)}
        />
      )}
      {asking && (
        <Confirm
          message={t("Disable the plugin?")}
          detail={[
            ...(asking.stops.length > 0
              ? [
                  t("Plugins that use {plugin} stop working too: {plugins}", {
                    plugin: asking.plugin,
                    plugins: asking.stops.join(", "),
                  }),
                ]
              : []),
            ...(asking.count > 0 ? movedLines(asking) : []),
          ]}
          ok={t("Disable")}
          cancel={t("Cancel")}
          onOk={() => {
            const { next } = asking
            setAsking(null)
            onChange(next)
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </Section>
  )
}
