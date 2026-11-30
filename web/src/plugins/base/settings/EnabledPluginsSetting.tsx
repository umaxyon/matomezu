// 追加プラグインの有効・無効（利用者の設定の項目 enabled-plugins）のビュー: 入れた追加プラグインごとの行に、有効のスイッチと、プラグインが名乗った名前（無ければ id）・id と版（v を付ける。常駐がまだ知らせていなければ出さない）・概要。
// 無効にするとき、そのプラグインが無いと読めなくなる物が在れば、件数と在る所（ブック・フォルダごと。多ければ先頭の 5 か所と、ほかの数）を出して確かめる。
// 行の概要の下に、そのプラグインの問題を 1 行ずつ出す（描く所が止まった・読めない物のフォルダにある物［開く］・定義の一部が効いていない。無効の行には常駐の数えた問題を出さない）。
// 立つときに読めずに外した追加プラグインは、押せないスイッチの行にする（enabled-plugins.ts の droppedRowsOf）

import { useState } from "react"
import { settingOr } from "../../../core/def/setting"
import { BROKEN } from "../../../core/folders"
import { currentScreen } from "../../../core/window"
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
import { type MovedPlace, movedPlacesOf } from "../library/outline"
import { LIBRARY_SCREEN, LIBRARY_UNREADABLE_OPEN } from "../library/screen"
import { usePutViewInside } from "../window/views-inside-hooks"
import styles from "./EnabledPluginsSetting.module.css"
import {
  addedPluginsOf,
  droppedRowsOf,
  pluginLabel,
  type RowProblems,
  rowProblemsOf,
  withPluginEnabled,
} from "./enabled-plugins"

// 問題の 1 行: 文 text と、読めない物のフォルダを開くボタンを添えるか
interface Problem {
  text: string
  open?: true
}

// 窓が見つける warning のうち、定義の一部が効いていない物（置けなかったウィジェット。常駐の plugin_problems.go の windowWarnedCodes と同じ）
const WINDOW_WARNED = new Set(["W016", "W017"])

// 値が無いときの有効なプラグイン（無し）
const NO_PLUGINS: readonly string[] = []

// 確かめている事: 設定を next に変えると、在る所 places の物（合わせて count 件）が読めない物のフォルダへ移る
interface Asking {
  plugin: string
  next: readonly string[]
  places: readonly MovedPlace[]
  count: number
  pages: boolean // 移る物がどれもページか
}

export function EnabledPluginsSetting({ label, value, onChange }: UserSettingControlProps<readonly string[]>) {
  const t = useMessages(kit)
  const added = addedPluginsOf(useInstance().plugins)
  const enabled = settingOr(value, NO_PLUGINS)
  const versions = useMatomezuState(s => s.hostPlugins?.versions)
  // プラグイン id の行に出す id と版（版を常駐がまだ知らせていなければ id だけ）
  const versionOf = (id: string, version: string | undefined) =>
    version === undefined ? id : t("{id} v{version}", { id, version })
  const movedIfOff = useMovedIfOff()
  const read = useReadState()
  const naming = useReadNaming()
  const nameOf = useNameOf()
  const { showToast } = useActions()
  const [asking, setAsking] = useState<Asking | null>(null)
  // プラグインの問題（行の概要の下に 1 つずつ並べる）: この窓で描く所が止まった
  const stopped = useMatomezuState(s => s.stoppedPlugins)
  const hostProblems = useMatomezuState(s => s.hostPlugins?.problems)
  const unreadable = useMatomezuState(s => s.unreadableFolder)
  const layoutWarnings = useLayoutWarnings()
  const own = layoutWarnings.flatMap(w => (WINDOW_WARNED.has(w.code) ? [w.plugin] : []))
  // 常駐が数えた問題の行（読めない物のフォルダにある物と、定義の一部が効いていない）
  const hostLines = ({ unreadable: count, warned }: RowProblems): Problem[] => [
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
  // プラグイン id の有効を on にする。無効にするときは、移る物を数えてもらい、在れば確かめる（形に合わない読めない物のフォルダなら何も移らないので、0 件と同じ）
  const change = async (id: string, on: boolean) => {
    const next = withPluginEnabled(enabled, id, on)
    if (on) return onChange(next)
    let moved: Awaited<ReturnType<typeof movedIfOff>>
    try {
      moved = await movedIfOff([id])
    } catch {
      showToast({ kind: "warn", message: kit.message("Could not check what will move") })
      return
    }
    if (moved === BROKEN || moved.length === 0) return onChange(next)
    const plugin = added.find(p => p.id === id)
    setAsking({
      plugin: plugin ? pluginLabel(plugin, t) : id,
      next,
      places: movedPlacesOf(moved, read(), naming()),
      count: moved.length,
      pages: moved.every(m => m.kind === "page"),
    })
  }
  return (
    <Section title={label}>
      {added.length === 0 && dropped.length === 0 ? <p>{t("No added plugins")}</p> : null}
      {added.map(p => (
        <label key={p.id} className={`${rowClass} ${styles.row}`}>
          <input type="checkbox" checked={enabled.includes(p.id)} onChange={e => void change(p.id, e.target.checked)} />
          <span>
            {p.title ? <strong>{t(p.title)} </strong> : null}
            <small>{versionOf(p.id, versions?.[p.id])}</small>
            {p.description ? (
              <>
                <br />
                <small>{t(p.description)}</small>
              </>
            ) : null}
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
            {problemLines([
              { text: t("⚠ It could not be read at startup, so it was removed") },
              ...(d.counted === null
                ? []
                : hostLines({ ...rowProblemsOf(d.counted, hostProblems, unreadable, []), warned: false })),
            ])}
          </span>
        </label>
      ))}
      {asking && (
        <Confirm
          message={t("Disable the plugin?")}
          detail={[
            t("Disabling {plugin} makes these unreadable. They move to the unreadable folder", {
              plugin: asking.plugin,
            }),
            t(asking.pages ? "{count} pages" : "{count} items", { count: asking.count }),
            ...shownPlaces(
              asking.places.map(place =>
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
            ),
            t("Enable it again and they go back where they were"),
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
