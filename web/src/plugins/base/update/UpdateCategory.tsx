// 設定カテゴリ「更新」: 今の版・新しい版（無ければ「最新です」）・確かめた時刻と［更新を確認］・自動で確かめるかのスイッチ。
// 新しい版があれば［更新する］（確かめのダイアログを経て、常駐が版を上げる。できれば古い版の画面のダイアログが出る）。
// 新しい版で立ったあとも、上げる途中でできなかった事があれば、その事とログを出す。
// 上げられなかったときと、画面から上げられないとき（入れた道具を見分けられない）は、
// 端末で打つと更新するコマンド matomezu update（Windows で npm から入れたなら matomezu.cmd update）を［コピー］付きで出す

import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useSettings } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { SettingLine } from "../settings/SettingLine"
import { UserSettings } from "../settings/UserSettings"
import { shownTime } from "../utils/shown-time"
import { useCopied, useMatomezuCommand } from "../window-io/hooks"
import {
  NO_LATEST,
  NO_UPDATE_RUN,
  NO_UPDATE_STATUS,
  NOT_CHECKED,
  type UpdateCheck,
  useCheckUpdate,
  useRunUpdate,
  useUpdateLog,
  useUpdateStatus,
} from "./hooks"
import { UPDATE_CHECK } from "./setting"
import styles from "./UpdateCategory.module.css"

type Checking = "idle" | "checking" | "failed"

export function UpdateCategory() {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const status = useUpdateStatus()
  const check = useCheckUpdate()
  const [checking, setChecking] = useState<Checking>("idle")
  if (status === NO_UPDATE_STATUS) return null
  const dev = status.state === "dev"
  const latest =
    status.state === "newer"
      ? status.latest === NO_LATEST
        ? ""
        : status.latest
      : status.state === "current"
        ? t("Up to date")
        : dev
          ? t("Development build")
          : t("Not checked yet")
  const onCheck = () => {
    setChecking("checking")
    check().then(
      () => setChecking("idle"),
      () => setChecking("failed"),
    )
  }
  return (
    <>
      <SettingLine label={t("This version")}>
        <span className={styles.value}>{status.version}</span>
      </SettingLine>
      <SettingLine label={t("Newest version")}>
        <span className={styles.value} data-newer={status.state === "newer" || undefined}>
          {latest}
        </span>
      </SettingLine>
      <SettingLine label={t("Checked")}>
        <span className={styles.value}>
          {status.checkedAt !== NOT_CHECKED ? shownTime(status.checkedAt, new Date(), lang) : "—"}
        </span>
        <ActionButton disabled={dev || checking === "checking"} onClick={onCheck}>
          {checking === "checking" ? t("Checking…") : t("Check for updates")}
        </ActionButton>
        {checking === "failed" && <span>{t("Could not check")}</span>}
      </SettingLine>
      <UserSettings settings={[UPDATE_CHECK.id]} />
      {(status.state === "newer" || status.run === "failed" || status.run === "running") && (
        <UpdateRow run={status.run} newer={status.state === "newer"} />
      )}
    </>
  )
}

// 上げたときの出力: 見せていない・読めなかった・読んだ物
type Log = { state: "hidden" } | { state: "failed" } | { state: "shown"; text: string }

// 出力は、上げられなかった訳の出る終わりを見せる
const toEnd = (log: HTMLPreElement | null) => {
  if (log) log.scrollTop = log.scrollHeight
}

// 「更新」の行。run は画面から版を上げる様子、newer は新しい版があるか（無ければ、版は上がったが、できなかった事がある）
function UpdateRow({ run, newer }: { run: UpdateCheck["run"]; newer: boolean }) {
  const t = useMessages(kit)
  const { label: copyLabel, copy } = useCopied()
  const command = `${useMatomezuCommand()} update`
  const start = useRunUpdate()
  const readLog = useUpdateLog()
  const [confirming, setConfirming] = useState(false)
  const [refused, setRefused] = useState(false) // 常駐に頼めなかった
  const [log, setLog] = useState<Log>({ state: "hidden" })
  if (run === "running" && log.state !== "hidden") setLog({ state: "hidden" })
  const failed = run === "failed" || (refused && run !== "running")
  const onStart = () => {
    setConfirming(false)
    setRefused(false)
    start().catch(() => setRefused(true))
  }
  const onLog = () => {
    if (log.state === "shown") return setLog({ state: "hidden" })
    readLog().then(
      text => setLog({ state: "shown", text }),
      () => setLog({ state: "failed" }),
    )
  }
  return (
    <SettingLine label={t("Updates")}>
      <div className={styles.update}>
        {run !== NO_UPDATE_RUN && (
          <span className={styles.command}>
            <ActionButton primary disabled={run === "running"} onClick={() => setConfirming(true)}>
              {run === "running" ? t("Updating…") : t("Update")}
            </ActionButton>
            {failed && (
              <span className={styles.failed}>
                {newer ? t("Could not update") : t("Some steps of the update failed")}
              </span>
            )}
            {run === "failed" && <ActionButton onClick={onLog}>{t("Show the log")}</ActionButton>}
          </span>
        )}
        {run === "failed" && log.state === "failed" && <span>{t("Could not read the log")}</span>}
        {run === "failed" && log.state === "shown" && (
          <pre ref={toEnd} className={styles.log}>
            {log.text.trim() || t("The log is empty")}
          </pre>
        )}
        {(failed || run === NO_UPDATE_RUN) && (
          <>
            <span>{t("Type this in a terminal to update")}</span>
            <span className={styles.command}>
              <code>{command}</code>
              <ActionButton onClick={() => copy(command)}>{copyLabel}</ActionButton>
            </span>
          </>
        )}
      </div>
      {confirming && (
        <Confirm
          message={t("Update matomezu?")}
          detail={[t("The screen and the AIs are disconnected for a moment at the end of the update")]}
          ok={t("Update")}
          cancel={t("Do not update")}
          onOk={onStart}
          onCancel={() => setConfirming(false)}
        />
      )}
    </SettingLine>
  )
}
