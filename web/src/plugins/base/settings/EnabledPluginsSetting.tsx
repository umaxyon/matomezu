// 追加プラグインの有効・無効（利用者の設定の項目 enabled-plugins）のビュー: 入れた追加プラグインごとの行に、有効のスイッチ（トグルボタン）と、プラグインが名乗った名前（無ければ id）・id と版（v を付ける。常駐がまだ知らせていなければ出さない）・概要。
// 無効にするときはいつも確かめ、そのプラグインが無いと読めなくなる物が在れば、件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）も出す。
// 有効・無効を変えたあとと、アンインストールしたあとは、ホストが組み直して画面が読み直されるまで、待つモーダルで待たせる（長引いたら閉じて戻れる）。
// 行の概要の下に、そのプラグインの問題を 1 行ずつ出す（描く所が止まった・読めない物のフォルダにある物［開く］・定義の一部が効いていない。無効の行には常駐の数えた問題を出さない）。
// 立つときに読めずに外した追加プラグインは、押せないスイッチの行にする（enabled-plugins.ts の droppedRowsOf）。
// 有効にするときは、名前・id と版・概要と、画面と同じ力で動くことを出して確かめる（リンクした追加プラグインも。開発中を装って確かめを飛ばさせない）
// 有効で、パーツポジションに出る物を持つ行には［パーツポジションで見る］を出し、押すとパーツポジションの設定カテゴリへ、そのプラグインの物がある区画だけに絞って移る。
// 保管庫フォルダに入れた物の行には、状態（有効・無効・立つときに読めずに外した）に関わらず［アンインストール］を出す（リンクした物は CLI で外すので出さない）。
// 押したら、止まる物・移る物・消える印の数をホストに数えてもらって確かめる
// 読めない物のフォルダの帯から、1 つのプラグインに絞って開かれたら（設定カテゴリへの絞り込み）、その行だけを出し、上の札の［すべて見る］で全部に戻す

import { useEffect, useId, useState } from "react"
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
import { Confirm, shownPlaces, Waiting } from "../dialog-host/Confirm"
import { rowClass, Section, Switch } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useMovedIfOff, useNameOf, useReadNaming } from "../library/hooks"
import { type MovedPlace, movedPlacesOf } from "../library/library-rows"
import { LIBRARY_SCREEN, LIBRARY_UNREADABLE_OPEN } from "../library/screen"
import { settingOr } from "../utils/setting-or"
import { usePutViewInside } from "../window/views-inside-hooks"
import { useArrangeSections } from "./arrangement-sections"
import { ARRANGEMENT_CATEGORY } from "./categories"
import { useCategoryFocus } from "./category-focus"
import styles from "./EnabledPluginsSetting.module.css"
import { droppedRowsOf, type RowProblems, rowProblemsOf, windowWarnedOf, withPluginEnabled } from "./enabled-plugins"
import { useIfUninstalled, usePluginTitle, useUninstallPlugin } from "./hooks"

// 問題の 1 行: 文 text と、読めない物のフォルダを開くボタンを添えるか
interface Problem {
  text: string
  open?: true
}

// 変えてから画面が読み直されるまでを待つ長さ（超えたら、待つモーダルに閉じるボタンを出す）
const WAIT_MS = 20_000

// 値が無いときの有効なプラグイン（無し）
const NO_PLUGINS: readonly string[] = []

// 移る物: 在る所 places の物（合わせて count 件。pages はどれもページか）
interface Moving {
  places: readonly MovedPlace[]
  count: number
  pages: boolean
}

// アンインストールを確かめている事: 入れた追加プラグイン id（出す名前 plugin・id と版 version）をアンインストールすると、プラグイン stops（出す名前）が止まり、
// moving が読めない物のフォルダへ移り、印 annotations 件が消える
interface Uninstalling {
  id: string
  plugin: string
  version: string
  stops: readonly string[]
  moving: Moving
  annotations: number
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
  const ifUninstalledOf = useIfUninstalled()
  const uninstallPlugin = useUninstallPlugin()
  // 保管庫フォルダに入れた追加プラグインの id
  const installed = useMatomezuState(s => s.hostPlugins?.installed)
  const [uninstalling, setUninstalling] = useState<Uninstalling | null>(null)
  // 行のスイッチと、名前の label を結ぶ id の頭（行の中のボタンと問題の行は label の外に置き、押してもスイッチを変えない）
  const rowId = useId()
  const sections = useArrangeSections()
  const focus = useCategoryFocus()
  const [asking, setAsking] = useState<Asking | null>(null)
  // 有効にするのを確かめている追加プラグインの id
  const [enabling, setEnabling] = useState<string | null>(null)
  // 画面が読み直されるのを待っている事（待つモーダルの文 message と、待ちが長引いたか late）
  const [waiting, setWaiting] = useState<{ message: string; late: boolean } | null>(null)
  const waitingNow = waiting !== null && !waiting.late
  useEffect(() => {
    if (!waitingNow) return
    const timer = setTimeout(() => setWaiting(w => (w ? { ...w, late: true } : w)), WAIT_MS)
    return () => clearTimeout(timer)
  }, [waitingNow])
  // 有効の設定を next に変えて、画面が読み直されるのを待つ（message は待つモーダルの文）
  const apply = (next: readonly string[], message: string) => {
    setWaiting({ message, late: false })
    onChange(next)
  }
  // プラグインの問題（行の概要の下に 1 つずつ並べる）: この窓で描く所が止まった
  const stopped = useMatomezuState(s => s.stoppedPlugins)
  const hostProblems = useMatomezuState(s => s.hostPlugins?.problems)
  const unreadable = useMatomezuState(s => s.unreadableFolder)
  const layoutWarnings = useLayoutWarnings()
  const own = windowWarnedOf(layoutWarnings)
  // 追加プラグイン id を出す名前
  const labelOf = usePluginTitle()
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
  // 読めない物のフォルダを開く（設定画面を閉じ、コントロールセンターなど、書庫の画面を中に描くスクリーンの上なら、その画面を出す値を入れてから。UnreadableNotice と同じ）
  const runOpen = useCommand(LIBRARY_UNREADABLE_OPEN.id).run
  const putInside = usePutViewInside(LIBRARY_SCREEN.id)
  const current = useMatomezuState(s => currentScreen(s.window).def)
  const closeDialog = useCommand(DIALOG_CLOSE.id).run
  // 設定画面は閉じてから開く（読めない物のフォルダが後ろに隠れない）
  const openUnreadable = () => {
    closeDialog()
    putInside(current)
    runOpen()
  }
  // 問題の行
  const problemLines = (problems: readonly Problem[]) =>
    problems.map(problem => (
      <small key={problem.text} className={styles.problem}>
        {problem.text}
        {problem.open ? (
          <>
            {" "}
            <button type="button" className={styles.open} onClick={openUnreadable}>
              {t("Open the unreadable folder from a plugin row")}
            </button>
          </>
        ) : null}
      </small>
    ))
  // プラグイン id の有効を on にする。無効にするときは、移る物と止まる物（それを依存先にする、動いているプラグイン）を数えてもらって確かめる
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
    let ifUninstalled: Awaited<ReturnType<typeof ifUninstalledOf>>
    try {
      ifUninstalled = await ifUninstalledOf(id)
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
    })
  }
  const uninstall = async (id: string, plugin: string) => {
    setUninstalling(null)
    setWaiting({ message: t("Uninstalling {plugin}…", { plugin }), late: false })
    const refused = () => {
      setWaiting(null)
      showToast({ kind: "warn", message: kit.message("Could not uninstall. Ask the AI for the reason") })
    }
    try {
      if ((await uninstallPlugin(id)).state === "refused") refused()
    } catch {
      refused()
    }
  }
  // 行の［パーツポジションで見る］（有効で、パーツポジションに出る物を持つ物だけ）
  const arrangeButton = (id: string) =>
    enabled.includes(id) && sectionsOwnedBy(sections, id).length > 0 ? (
      <button type="button" className={styles.open} onClick={() => focus.open(ARRANGEMENT_CATEGORY.id, id)}>
        {t("Show in Arrangement")}
      </button>
    ) : null
  // 行の［アンインストール］
  const uninstallButton = (id: string, plugin: string) => (
    <button type="button" className={styles.open} onClick={() => void askUninstall(id, plugin)}>
      {t("Uninstall from a plugin row")}
    </button>
  )
  // 行のボタンの 1 行（［パーツポジションで見る］［アンインストール］。どちらも無ければ出さない）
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
  // アンインストールの確かめの行（止まる物・移る物・消える印・読み直すこと）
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
    t("Uninstalling it reloads the screen"), // 有効でなくても、ホストは外したプラグインの組を窓に知らせ、窓は読み直す
  ]
  // 絞っているプラグイン（読めない物のフォルダの帯から開いたとき）の行だけ。その行が無ければ全部
  const focusedAdded = added.filter(p => p.id === focus.value)
  const focusedDropped = dropped.filter(d => d.name === focus.value)
  const focused = focusedAdded.length > 0 || focusedDropped.length > 0
  const shownAdded = focused ? focusedAdded : added
  const shownDropped = focused ? focusedDropped : dropped
  return (
    <Section title={label}>
      {focused && focus.value !== null ? (
        <p className={styles.focus}>
          <span>{t('Showing only "{plugin}"', { plugin: labelOf(focus.value) })}</span>
          <button type="button" className={styles.open} onClick={focus.clear}>
            {t("Show all")}
          </button>
        </p>
      ) : null}
      {added.length === 0 && dropped.length === 0 ? <p>{t("No added plugins")}</p> : null}
      {shownAdded.map((p, i) => (
        <div key={p.id} className={`${rowClass} ${styles.row}`}>
          <Switch
            id={`${rowId}-${i}`}
            label={[names?.[p.id]?.title, versionOf(p.id, versions?.[p.id])].filter(Boolean).join(" ")}
            checked={enabled.includes(p.id)}
            onChange={on => void change(p.id, on)}
          />
          <div className={styles.body}>
            <label htmlFor={`${rowId}-${i}`}>
              {names?.[p.id] ? <strong>{names[p.id]?.title} </strong> : null}
              <small>{versionOf(p.id, versions?.[p.id])}</small>
              {names?.[p.id]?.description ? (
                <>
                  <br />
                  <small>{names[p.id]?.description}</small>
                </>
              ) : null}
            </label>
            {rowButtons(p.id)}
            {problemLines(problemsOf(p.id))}
          </div>
        </div>
      ))}
      {shownDropped.map((d, i) => (
        // 外した物は id が無いか重なりうるので、並びの順で見分ける
        // biome-ignore lint/suspicious/noArrayIndexKey: 外した物の並びは、窓を開いている間は変わらない
        <div key={i} className={`${rowClass} ${styles.row}`}>
          <Switch id={`${rowId}-dropped-${i}`} label={d.name} checked={false} disabled onChange={() => {}} />
          <div className={styles.body}>
            <label htmlFor={`${rowId}-dropped-${i}`}>
              <small>{d.folder === null ? d.name : t("{name} ({folder})", { name: d.name, folder: d.folder })}</small>
            </label>
            {d.uninstall !== null ? (
              <span className={styles.buttons}>{uninstallButton(d.uninstall, d.name)}</span>
            ) : null}
            {problemLines([
              { text: t("⚠ It could not be read at startup, so it was removed") },
              ...(d.counted === null
                ? []
                : hostLines({ ...rowProblemsOf(d.counted, hostProblems, unreadable, []), warned: false })),
            ])}
          </div>
        </div>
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
            apply(withPluginEnabled(enabled, id, true), t("Enabling {plugin}…", { plugin: labelOf(id) }))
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
          onOk={() => void uninstall(uninstalling.id, uninstalling.plugin)}
          onCancel={() => setUninstalling(null)}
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
            ...(asking.count > 0 ? movedLines(asking) : []),
            t("Disabling it reloads the screen"),
          ]}
          ok={t("Disable")}
          cancel={t("Cancel")}
          onOk={() => {
            const { next, plugin } = asking
            setAsking(null)
            apply(next, t("Disabling {plugin}…", { plugin }))
          }}
          onCancel={() => setAsking(null)}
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
                  onAction: () => setWaiting(null),
                }
              : undefined
          }
        />
      )}
    </Section>
  )
}
