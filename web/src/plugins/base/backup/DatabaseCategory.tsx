// 設定カテゴリ「データベース」: 一番上に使っている データベースの接続文字列（見せるだけ。パスワードは伏せた物。「？」で書く所の案内）。その下に毎日取るかのスイッチと置き場（パスを書くか［既定の置き場に］。書けないフォルダは常駐が断る）。置き場と残す数は、打って離れたときと、設定画面を閉じるときに頼む。
// その下に、取る時の説明・残す数・［今すぐ取る］と、今の置き場のバックアップの一覧（取った時刻・きっかけ・大きさ・［リストア］）。
// ［リストア］は確かめのダイアログを経て、常駐に一覧の中の名前で頼む（常駐は止まって立ち直り、窓はリストアされたと出す）。
// 頼んだあとは、立ち直った常駐に一覧を聞き直し、入れ替えられずに立ち直ったなら（restoreFailed）できなかったと出す。
// 一番下に、画面が開けないときに端末で打つ matomezu restore。利用者の窓でなければ（常駐が答えなければ）何も出さない
import { useEffect, useRef, useState } from "react"
import type { BackupEntry, BackupList } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { useActions, useSettings } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton, Note, Problem, Switch } from "../dialog-host/FormParts"
import { NumberInput } from "../dialog-host/NumberInput"
import { SettingLine } from "../dialog-host/SettingLine"
import { useOnUnmount } from "../dialog-host/useOnUnmount"
import { kit } from "../kit"
import settings from "../settings/UserSettings.module.css"
import { TextField } from "../text/TextField"
import { dateTimeText, numberText } from "../utils/shown-time"
import { useCopied, useMatomezuCommand } from "../window-io/hooks"
import styles from "./DatabaseCategory.module.css"
import { BACKUPS_LOADING, BACKUPS_UNAVAILABLE, useBackups } from "./hooks"

// 大きさの見せ方（KB か MB）
const shownSize = (size: number, lang: string): string => {
  const mb = size / 1024 / 1024
  if (mb < 1) return `${numberText(Math.max(1, Math.round(size / 1024)), lang)} KB`
  return `${mb < 10 ? numberText(mb, lang, 1) : numberText(Math.round(mb), lang)} MB`
}

// 設定を変えられなかったわけの文言
const REFUSED = {
  "not-writable": kit.message("matomezu cannot write in this folder"),
  failed: kit.message("Could not change the settings"),
}

type Pending = "idle" | "working" | "failed"

// 設定を変えられなかったわけ。置き場を頼んだときの物と、ほかの設定を頼んだときの物を分けて持つ（ほかの設定が通っても、置き場のわけは残す）
type Refusals = { dir?: keyof typeof REFUSED; others?: keyof typeof REFUSED }

// リストアを頼んだあと、一覧を聞き直す間
const RESTORE_POLL_MS = 2000

export function DatabaseCategory() {
  const backups = useBackups()
  if (backups.list === BACKUPS_LOADING || backups.list === BACKUPS_UNAVAILABLE) return null
  const { list, ...asks } = backups
  return <Backups list={list} {...asks} />
}

function Backups({
  list,
  take,
  configure,
  restore,
  reload,
}: { list: BackupList } & Omit<ReturnType<typeof useBackups>, "list">) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { showToast } = useActions()
  const { label: copyLabel, copy } = useCopied()
  const command = `${useMatomezuCommand()} restore`
  const [dir, setDir] = useState(list.dir)
  const [refusals, setRefusals] = useState<Refusals>({})
  const [taking, setTaking] = useState<Pending>("idle")
  const [restoring, setRestoring] = useState<BackupEntry | null>(null)
  const [restored, setRestored] = useState<"idle" | "started" | "failed" | "unknown" | "newer">("idle")
  const [askedWith, setAskedWith] = useState<BackupList | null>(null) // リストアを頼んだときの一覧
  const typed = useRef(false) // 置き場を、最後に頼んだあとに打ったか
  const latest = useRef(list) // 常駐が最後に答えた設定
  latest.current = list
  const asking = useRef<Promise<void>>(Promise.resolve())
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  // 変えられなかったわけを、下に出す（答えが来る前に設定画面を閉じていれば、トーストで知らせる）
  const refuse = (of: keyof Refusals, why: keyof typeof REFUSED) => {
    if (shown.current) setRefusals(was => ({ ...was, [of]: why }))
    else showToast({ kind: "warn", message: REFUSED[why] })
  }
  // 設定はまとめて頼むので、前の答えを待ってから、その設定に next を重ねて頼む（待つ間に頼んだ物どうしが、互いを元に戻さない）。
  // 変わる物が無ければ頼まない。比べるのも前の答えを待ってから（待つ間に元の値へ戻したのを、変わらないと取り違えない）。
  // 置き場は、空なら既定の置き場。既定の置き場は空で頼む（既定の置き場が変わっても付いていく）
  const change = (next: { daily?: BackupList["daily"]; keep?: number; dir?: string }) => {
    const of = next.dir === undefined ? "others" : "dir"
    const ask = async () => {
      const { daily, keep, dir: now, defaultDir } = latest.current
      const want = { daily, keep, dir: now, ...next }
      if (want.dir === "") want.dir = defaultDir
      if (want.daily !== daily || want.keep !== keep || want.dir !== now) {
        const answer = await configure({ ...want, dir: want.dir === defaultDir ? "" : want.dir })
        if (!answer.ok) return refuse(of, "not-writable")
        latest.current = answer.backups
      }
      // 置き場の断りと打ったパスは、置き場を頼み直すか、空にして離れるまで残す。置き場が通れば、ほかの設定のわけも消す
      if (of === "others") return setRefusals(was => ({ dir: was.dir }))
      setRefusals({})
      if (!typed.current) setDir(latest.current.dir)
    }
    asking.current = asking.current.then(ask).catch(() => refuse(of, "failed"))
  }
  const onDir = () => {
    typed.current = false
    const path = dir.trim()
    if (path === "") {
      setRefusals(was => ({ others: was.others }))
      return setDir(latest.current.dir)
    }
    change({ dir: path })
  }
  // 離れたときと、離れないまま設定画面を閉じたときは、打ってあれば頼む（断られたパスを、打ち直さないまま頼み直さない）
  const leaveDir = () => {
    if (typed.current) onDir()
  }
  useOnUnmount(leaveDir, {
    value: typed.current ? dir : null,
    restore: was => {
      typed.current = was !== null
      setDir(was ?? latest.current.dir)
    },
  })
  const onTake = () => {
    setTaking("working")
    take().then(
      () => setTaking("idle"),
      () => setTaking("failed"),
    )
  }
  const onRestore = (entry: BackupEntry) => {
    setRestoring(null)
    setAskedWith(list)
    restore(entry.name).then(
      answer => {
        setRestored(answer.ok ? "started" : answer.reason)
        if (!answer.ok) reload()
      },
      () => setRestored("failed"),
    )
  }
  // リストアを頼んだあとは、立ち直った常駐が答えるまで一覧を聞き直す（入れ替えたなら、窓はリストアされたと出して止まる）
  useEffect(() => {
    if (restored !== "started") return
    const timer = setInterval(reload, RESTORE_POLL_MS)
    return () => clearInterval(timer)
  }, [restored, reload])
  // 頼んだときの一覧のあとに届いた一覧で見る（前に失敗した印を、頼んだ物の失敗と取り違えない）
  if (restored === "started" && list !== askedWith && list.restoreFailed) setRestored("failed")
  const kindOf = (kind: string): string =>
    ({
      daily: t("Daily"),
      manual: t("Manual"),
      "before-form": t("Before the data format changed"),
      "before-restore": t("Before a restore"),
    })[kind] ?? kind
  return (
    <div>
      <SettingLine label={t("Database")} help={t("See database.json. SQLite and PostgreSQL can be used")}>
        <code className={styles.database}>{list.database}</code>
      </SettingLine>
      <SettingLine label={t("Take backups")}>
        <Switch
          label={t("Take backups")}
          checked={list.daily === "on"}
          onChange={on => change({ daily: on ? "on" : "off" })}
        />
      </SettingLine>
      <SettingLine label={t("Folder")}>
        <div className={styles.folder}>
          <span className={styles.line}>
            <TextField
              assists={false}
              aria-label={t("Folder")}
              className={settings.control}
              value={dir}
              onChange={e => {
                typed.current = true
                setDir(e.target.value)
              }}
              onBlur={leaveDir}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) onDir()
              }}
            />
            <ActionButton
              disabled={list.dir === list.defaultDir && dir === list.dir}
              onClick={() => {
                typed.current = false
                change({ dir: "" })
              }}
            >
              {t("Use the default folder")}
            </ActionButton>
          </span>
          <Note>{t("Write the path of a folder. Backups in the old folder stay there")}</Note>
          {refusals.dir && <Problem>{t(REFUSED[refusals.dir])}</Problem>}
          {refusals.others && refusals.others !== refusals.dir && <Problem>{t(REFUSED[refusals.others])}</Problem>}
        </div>
      </SettingLine>
      <p className={styles.about}>
        {t("The data is backed up once a day (on days with changes) and before the data format changes")}
      </p>
      <SettingLine label={t("Backups to keep")}>
        <span className={styles.line}>
          <NumberInput
            label={t("Backups to keep")}
            className={settings.control}
            value={list.keep}
            min={1}
            step={1}
            enterLeaves
            leavesOnClose
            accepts={n => Number.isInteger(n) && n >= 1}
            onLeave={n => {
              if (typeof n === "number") change({ keep: n })
            }}
          />
          <span className={styles.grow} />
          <ActionButton primary disabled={taking === "working"} onClick={onTake}>
            {taking === "working" ? t("Backing up…") : t("Back up now")}
          </ActionButton>
        </span>
      </SettingLine>
      {taking === "failed" && <Problem>{t("Could not back up")}</Problem>}
      {restored === "started" && <p role="status">{t("Restoring… matomezu restarts")}</p>}
      {restored === "failed" && <Problem>{t("Could not restore the data")}</Problem>}
      {restored === "unknown" && <Problem>{t("This backup is no longer there")}</Problem>}
      {restored === "newer" && <Problem>{t("This backup is from a newer version of matomezu")}</Problem>}
      {list.entries.length === 0 ? (
        <p className={styles.about}>{t("No backups yet")}</p>
      ) : (
        <table className={styles.list}>
          <thead>
            <tr>
              <th>{t("Taken at")}</th>
              <th>{t("Reason")}</th>
              <th>{t("Size")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.entries.map(e => (
              <tr key={e.name}>
                <td>{dateTimeText(e.at, lang)}</td>
                <td>{kindOf(e.kind)}</td>
                <td>{shownSize(e.size, lang)}</td>
                <td className={styles.act}>
                  {e.newer ? (
                    <span>{t("From a newer version")}</span>
                  ) : (
                    <ActionButton disabled={restored === "started"} onClick={() => setRestoring(e)}>
                      {t("Restore the data")}
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Note>{t("Keeps the newest 3 of each of “Before the data format changed” and “Before a restore”")}</Note>
      <div className={styles.command}>
        <span>{t("When the screen does not open, type this in a terminal to restore")}</span>
        <code>{command}</code>
        <ActionButton onClick={() => copy(command)}>{copyLabel}</ActionButton>
      </div>
      {restoring && (
        <Confirm
          message={t("Restore the data as it was at {at}?", { at: dateTimeText(restoring.at, lang) })}
          detail={[
            t("Changes made after that are lost (the data as it is now is backed up first)"),
            t("matomezu restarts, and the open screens are to be reloaded"),
            t(
              "When paired with other hosts, this host may get out of step with them (pairings and messages go back to that time too)",
            ),
            t("The conversations and memories of the AIs that joined do not go back. The AIs are told of the restore"),
          ]}
          ok={t("Restore the data")}
          cancel={t("Do not restore")}
          width={520}
          onOk={() => onRestore(restoring)}
          onCancel={() => setRestoring(null)}
        />
      )}
    </div>
  )
}
