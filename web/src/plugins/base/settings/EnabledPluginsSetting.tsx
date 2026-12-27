// 追加プラグインの有効・無効（利用者の設定の項目 enabled-plugins）のビュー: 入れた追加プラグインごとの行に、有効のスイッチ（トグルボタン）と、プラグインが名乗った名前（無ければ id）・id と版（v を付ける。常駐がまだ知らせていなければ出さない）・概要。
// 無効にするときはいつも確かめ、そのプラグインが無いと読めなくなる物が在れば、件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）も出す。
// 有効・無効を変えたあとと、アンインストールしたあとは、ホストが組み直して画面が読み直されるまで、待つモーダルで待たせる（長引いたら閉じて戻れる）。
// 行の概要の下に、そのプラグインの問題を 1 行ずつ出す（描く所が止まった・読めない物のフォルダにある物［開く］・定義の一部が効いていない。無効の行には常駐の数えた問題を出さない）。
// 立つときに読めずに外した追加プラグインは、押せないスイッチの行にする（enabled-plugins.ts の droppedRowsOf）。
// 有効にするときは、名前・id と版・概要と、画面と同じ力で動くことを出して確かめる（開発中を装って確かめを飛ばさせない）
// 有効で、パーツポジションに出る物を持つ行には［パーツポジションで見る］を出し、押すとパーツポジションの設定カテゴリへ、そのプラグインの物がある区画だけに絞って移る。
// 保管庫フォルダに入れた物の行には、状態（有効・無効・立つときに読めずに外した）に関わらず［アンインストール］を出す。
// 押したら、止まる物・移る物・消える印の数をホストに数えてもらって確かめる
// 入れた物の行の下に、まだ入れていない同梱プラグインの小見出しと行（BundledPluginRows）を出し、同梱プラグインから入れた物の行には同梱の新しい版を出す。
// 節の末尾の［追加プラグインをインストール…］は、入れる元を常駐に読んでもらうダイアログを開き、読めたら名乗り・入れ替える物・移る物を出して確かめてから入れる
// 読めない物のフォルダの帯から、1 つのプラグインに絞って開かれたら（設定カテゴリへの絞り込み）、その行だけを出し、上の札の［すべて見る］で全部に戻す

import { useId, useState } from "react"
import { BROKEN } from "../../../core/folders"
import type { BundledPlugin, InstallOrigin, StagedPlugin } from "../../../store/host-state"
import { sectionsOwnedBy } from "../../../ui/arrangement"
import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { useInstance, useLayoutWarnings, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { ActionButton, rowClass, Section, Switch } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useMovedIfOff, useNameOf, useReadNaming } from "../library/hooks"
import { movedPlacesOf } from "../library/library-rows"
import { HelpButton } from "../utils/HelpButton"
import { settingOr } from "../utils/setting-or"
import { useInPane } from "../window-io/hooks"
import { UsualBrowserOnly } from "../window-io/UsualBrowserOnly"
import { useArrangeSections } from "./arrangement-sections"
import { BundledNewerLine, BundledPluginRows } from "./BundledPluginRows"
import { ARRANGEMENT_CATEGORY } from "./categories"
import { useCategoryFocus } from "./category-focus"
import { EnabledPluginDialogs, useWaitingFor } from "./EnabledPluginDialogs"
import { ProblemLines, useOpenUnreadable } from "./EnabledPluginProblems"
import styles from "./EnabledPluginsSetting.module.css"
import {
  type Asking,
  droppedRowsOf,
  hostLines,
  type Installing,
  type Moving,
  originText,
  problemsOf,
  rowProblemsOf,
  type Uninstalling,
  windowWarnedOf,
  withPluginEnabled,
} from "./enabled-plugins"
import { useIfUninstalled, useInstallPlugin, usePluginTitle, useUninstallPlugin } from "./hooks"
import { InstallSourceDialog } from "./InstallSourceDialog"

// 値が無いときの有効なプラグイン（無し）
const NO_PLUGINS: readonly string[] = []
// 同梱プラグインが無いとき
const NO_BUNDLED: readonly BundledPlugin[] = []

export function EnabledPluginsSetting({ label, value, onChange }: UserSettingControlProps<readonly string[]>) {
  const t = useMessages(kit)
  const added = useInstance().added
  const enabled = settingOr(value, NO_PLUGINS)
  const versions = useMatomezuState(s => s.hostPlugins?.versions)
  // 追加プラグインの名前と概要（matomezu.json から。常駐がまだ知らせていなければ id だけ）
  const names = useMatomezuState(s => s.hostPlugins?.names)
  const origins = useMatomezuState(s => s.hostPlugins?.origins)
  const bundled = useMatomezuState(s => s.hostPlugins?.bundled) ?? NO_BUNDLED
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
  const [uninstalling, setUninstalling] = useState<Uninstalling | null>(null)
  const { installStaged, unstagePlugin } = useInstallPlugin()
  const inPane = useInPane()
  // インストールの入れる元を選んでいるか（1 段目のダイアログ）と、読めた物の確かめ
  const [choosingSource, setChoosingSource] = useState(false)
  const [installing, setInstalling] = useState<Installing | null>(null)
  // 行のスイッチと、名前の label を結ぶ id の頭（行の中のボタンと問題の行は label の外に置き、押してもスイッチを変えない）
  const rowId = useId()
  const sections = useArrangeSections()
  const focus = useCategoryFocus()
  const [asking, setAsking] = useState<Asking | null>(null)
  // 有効にするのを確かめている追加プラグインの id
  const [enabling, setEnabling] = useState<string | null>(null)
  const [waiting, setWaiting] = useWaitingFor()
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
  const problemsFrom = { stopped, enabled, problems: hostProblems, unreadable, own }
  const dropped = droppedRowsOf(
    hostProblems,
    added.map(p => p.id),
  )
  const openUnreadable = useOpenUnreadable()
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
  // 常駐が読んだ入れる元 plugin を、インストールの確かめに出す
  const confirmInstall = (plugin: StagedPlugin) =>
    setInstalling({
      staged: plugin.staged,
      id: plugin.id,
      plugin: plugin.title,
      version: plugin.version,
      ...(plugin.description ? { description: plugin.description } : {}),
      ...(plugin.installed !== undefined ? { installed: plugin.installed } : {}),
      change: plugin.change,
      origin: plugin.origin,
      ...(plugin.installedOrigin ? { installedOrigin: plugin.installedOrigin } : {}),
      sameOrigin: plugin.sameOrigin,
      keepsOn: plugin.keepsOn,
      unmet: plugin.unmet,
      stops: plugin.stops.map(labelOf),
      moving: movingOf(plugin.moved),
    })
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
  const install = async (i: Installing) => {
    setInstalling(null)
    setWaiting({ message: t("Installing {plugin}…", { plugin: i.plugin }), late: false })
    const refused = () => {
      setWaiting(null)
      showToast({ kind: "warn", message: kit.message("Could not install. Ask the AI for the reason") })
    }
    try {
      if ((await installStaged(i.staged, i.id)).state === "refused") refused()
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
    // ホストの追加プラグインは、どれも保管庫フォルダに入れた物
    const removable = versions?.[id] !== undefined
    return arrange || removable ? (
      <span className={styles.buttons}>
        {arrange}
        {removable ? uninstallButton(id, labelOf(id)) : null}
      </span>
    ) : null
  }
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
              <OriginHelp origin={origins?.[p.id]} />
              {names?.[p.id]?.description ? (
                <>
                  <br />
                  <small>{names[p.id]?.description}</small>
                </>
              ) : null}
            </label>
            {rowButtons(p.id)}
            <BundledNewerLine bundled={bundled.find(b => b.id === p.id)} onStaged={confirmInstall} />
            <ProblemLines problems={problemsOf(p.id, problemsFrom, labelOf, t)} onOpen={openUnreadable} />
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
            <ProblemLines
              problems={[
                { text: t("⚠ It could not be read at startup, so it was removed") },
                ...(d.counted === null
                  ? []
                  : hostLines(
                      { ...rowProblemsOf(d.counted, hostProblems, unreadable, []), warned: false },
                      labelOf,
                      t,
                    )),
              ]}
              onOpen={openUnreadable}
            />
          </div>
        </div>
      ))}
      {focused ? null : <BundledPluginRows bundled={bundled} onStaged={confirmInstall} />}
      <span className={styles.install}>
        <ActionButton primary disabled={inPane} onClick={() => setChoosingSource(true)}>
          {t("Install an added plugin…")}
        </ActionButton>
      </span>
      <UsualBrowserOnly />
      {choosingSource && (
        <InstallSourceDialog
          onCancel={() => setChoosingSource(false)}
          onStaged={plugin => {
            setChoosingSource(false)
            confirmInstall(plugin)
          }}
        />
      )}
      <EnabledPluginDialogs
        enabling={
          enabling === null
            ? null
            : {
                plugin: labelOf(enabling),
                version: versionOf(enabling, versions?.[enabling]),
                description: names?.[enabling]?.description,
              }
        }
        uninstalling={uninstalling}
        installing={installing}
        asking={asking}
        waiting={waiting}
        nameOf={nameOf}
        onEnable={() => {
          if (enabling === null) return
          const id = enabling
          setEnabling(null)
          apply(withPluginEnabled(enabled, id, true), t("Enabling {plugin}…", { plugin: labelOf(id) }))
        }}
        onCancelEnable={() => setEnabling(null)}
        onUninstall={u => void uninstall(u.id, u.plugin)}
        onCancelUninstall={() => setUninstalling(null)}
        onInstall={i => void install(i)}
        onCancelInstall={i => {
          setInstalling(null)
          void unstagePlugin(i.staged).catch(() => {}) // 捨てられなくても、常駐は古い物から捨てる
        }}
        onDisable={a => {
          setAsking(null)
          apply(a.next, t("Disabling {plugin}…", { plugin: a.plugin }))
        }}
        onCancelDisable={() => setAsking(null)}
        onCloseWait={() => setWaiting(null)}
      />
    </Section>
  )
}

// 追加プラグインの行の、インストール元の (?)。押すと、どこから入れたかの文を吹き出しに出す
function OriginHelp({ origin }: { origin: InstallOrigin | undefined }) {
  const t = useMessages(kit)
  if (!origin) return null
  return (
    <>
      {" "}
      <span className={styles.originHelp}>
        <HelpButton
          text={t("Installed from {origin}", { origin: originText(origin, t) })}
          label={t("Where it was installed from")}
        />
      </span>
    </>
  )
}
