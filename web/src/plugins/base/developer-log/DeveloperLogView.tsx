// 実行ログの画面（コントロールセンターのコンテンツエリアが描く）: タブ「AI の呼び出し」と「warning」。
// 内蔵ブラウザの窓では、AI も画面を読めるので出さない（常駐も渡さない）。
// 呼び出しは新しい順で、行を押すと下に説明・対象・引数を開く。引数は常駐が長さで切るので、JSON として読まずに文のまま出す
import { Fragment, useState } from "react"
import type { DeveloperLogCall } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { useSettings } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useScreenRegionRef } from "../stand/anchor-context"
import { OneLineText } from "../text/OneLineText"
import { useInPane } from "../window-io/hooks"
import { UsualBrowserOnly } from "../window-io/UsualBrowserOnly"
import styles from "./DeveloperLogView.module.css"
import { useDeveloperLog } from "./hooks"
import {
  ALL_PLUGINS,
  calledText,
  clockText,
  pluginsIn,
  pluginsOfCall,
  shownCalls,
  shownWarnings,
  targetText,
} from "./log"

const OUTCOMES = { ok: "Call succeeded", refused: "Call refused", failed: "Call failed" } as const

export function DeveloperLogView({ className }: { className?: string }) {
  const shape = className ? `${styles.log} ${className}` : styles.log
  if (!useInPane()) return <LogTabs className={shape} />
  return (
    <div className={shape}>
      <UsualBrowserOnly />
    </div>
  )
}

function LogTabs({ className }: { className: string | undefined }) {
  const t = useMessages(kit)
  const { log, failed, clear } = useDeveloperLog()
  const [tab, setTab] = useState<"calls" | "warnings">("calls")
  const [plugin, setPlugin] = useState(ALL_PLUGINS)
  const [failuresOnly, setFailuresOnly] = useState(false)
  const region = useScreenRegionRef(kit.name(tab === "calls" ? "developer-log-calls" : "developer-log-warnings"))
  const plugins = pluginsIn(tab === "calls" ? log.calls.map(pluginsOfCall) : log.warnings.map(w => [w.plugin]))
  // 選んだプラグインの行が無くなっても、選んだまま（一覧にも残す）
  const options = plugin === ALL_PLUGINS || plugins.includes(plugin) ? plugins : [plugin, ...plugins]
  const calls = shownCalls(log.calls, plugin, failuresOnly)
  const warnings = shownWarnings(log.warnings, plugin)
  const tabs = [
    { id: "calls", title: t("AI calls") },
    { id: "warnings", title: t("warning {count}", { count: log.warnings.length }) },
  ] as const
  return (
    <div className={className}>
      <div className={styles.head}>
        <div className={styles.tabs} role="tablist">
          {tabs.map(({ id, title }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={styles.tab}
              onClick={() => setTab(id)}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.filters}>
        <label className={styles.filter}>
          {t("Plugin of the log")}
          <select aria-label={t("Plugin of the log")} value={plugin} onChange={e => setPlugin(e.target.value)}>
            <option value={ALL_PLUGINS}>{t("All plugins")}</option>
            {options.map(id => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>
        {tab === "calls" && (
          <>
            <label className={styles.filter}>
              <input type="checkbox" checked={failuresOnly} onChange={e => setFailuresOnly(e.target.checked)} />
              {t("Failures only")}
            </label>
            <span className={styles.space} />
            <ActionButton disabled={log.calls.length === 0} onClick={clear}>
              {t("Clear the log")}
            </ActionButton>
          </>
        )}
      </div>
      {failed && <p className={styles.empty}>{t("Could not read the execution log")}</p>}
      <div ref={region} className={styles.list}>
        {tab === "calls" ? (
          calls.length > 0 ? (
            <CallTable calls={calls} />
          ) : (
            !failed && <p className={styles.empty}>{t("No calls")}</p>
          )
        ) : warnings.length > 0 ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.code}>{t("Number of the warning")}</th>
                <th className={styles.plugin}>{t("Plugin of the log")}</th>
                <th>{t("Text of the warning")}</th>
              </tr>
            </thead>
            <tbody>
              {warnings.map(w => (
                <tr key={`${w.code} ${w.plugin} ${w.text}`}>
                  <td className={styles.failed}>{w.code}</td>
                  <td>
                    <OneLineText as="div" text={w.plugin} title={w.plugin} />
                  </td>
                  <td lang="en" className={styles.mono}>
                    {w.text}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          !failed && <p className={styles.empty}>{t("No warnings")}</p>
        )}
      </div>
    </div>
  )
}

function CallTable({ calls }: { calls: readonly DeveloperLogCall[] }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const [opened, setOpened] = useState(0) // 開いている呼び出しの番号（番号は 1 からなので、0 はどれも開いていない）
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th className={styles.time}>{t("Time of the call")}</th>
          <th className={styles.room}>{t("Workroom")}</th>
          <th>{t("Called action")}</th>
          <th className={styles.outcome}>{t("Outcome of the call")}</th>
          <th className={styles.reason}>{t("Reason of the refusal")}</th>
        </tr>
      </thead>
      <tbody>
        {calls.map(call => {
          const open = opened === call.seq
          return (
            <Fragment key={call.seq}>
              <tr className={styles.row} data-open={open} onClick={() => setOpened(open ? 0 : call.seq)}>
                <td>
                  <button type="button" className={styles.opener} aria-expanded={open}>
                    {clockText(call.time, lang)}
                  </button>
                </td>
                <td>
                  <OneLineText as="div" text={call.workroom ?? ""} title={call.workroom} />
                </td>
                <td>
                  <OneLineText as="div" text={calledText(call)} title={calledText(call)} />
                </td>
                <td>
                  <span className={styles[call.outcome]}>{t(OUTCOMES[call.outcome])}</span>
                </td>
                <td>
                  <OneLineText as="div" className={styles.mono} text={call.reason ?? ""} title={call.reason} />
                </td>
              </tr>
              {open && (
                <tr className={styles.opened}>
                  <td colSpan={5}>
                    <CallDetail call={call} />
                  </td>
                </tr>
              )}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

function CallDetail({ call }: { call: DeveloperLogCall }) {
  const t = useMessages(kit)
  const target = targetText(call, { book: t("Book"), page: t("Page"), record: t("Record of the call") })
  return (
    <dl className={styles.detail}>
      {call.actions.length > 1 && (
        <>
          <dt>{t("Called action")}</dt>
          <dd>{calledText(call)}</dd>
        </>
      )}
      {call.detail && (
        <>
          <dt>{t("Explanation of the call")}</dt>
          <dd className={styles.mono}>{call.detail}</dd>
        </>
      )}
      {target !== "" && (
        <>
          <dt>{t("Target of the call")}</dt>
          <dd>{target}</dd>
        </>
      )}
      {call.args && (
        <>
          <dt>{t("Arguments of the call")}</dt>
          <dd>
            <pre className={styles.args}>{call.args}</pre>
            {call.argsCut && <span className={styles.note}>{t("Cut because it is long")}</span>}
          </dd>
        </>
      )}
    </dl>
  )
}
