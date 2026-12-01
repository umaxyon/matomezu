// ほかのマシンのブラウザから画面を使う所（LAN の画面の入口）の行とダイアログ。
// 設定の行: 入なら、画面のアドレス（番地ごとに https の URL と［コピー］）・ほかのマシンで開く［コードを出す］・使っているブラウザの数と［一覧］。
// 入口を開けなかったら、その理由の 1 行。
// コードのダイアログ: 開くアドレス・警告の越え方・6 桁の短いコード（開くたびに出し直す。前のコードは使えなくなる）と、切れるまでの残り（切れたら［もう一度出す］）。
// ブラウザの一覧のダイアログ: 画面 cookie を持つブラウザ（このマシンの物も）の、名前・開いた所・最後に使った時刻と［取り消す］。
// どちらのダイアログも設定のダイアログから開くので（ダイアログは 1 つだけ）、閉じたら設定の「ネットワーク」に戻る
import { useEffect, useState } from "react"
import { type DialogProps, type UserSettingControlProps, useActions, useMessages } from "../../plugin-api/ui"
import {
  ActionButton,
  type BrowserInUse,
  Dialog,
  Elapsed,
  type HostEntrance,
  NO_HOST_STATUS,
  NO_PORT,
  NOT_TOLD,
  ON_THIS_MACHINE,
  type ScreenCode,
  SettingRow,
  Switch,
  TextAround,
  useCopyText,
  useHostStatus,
  useOpenSettings,
  useScreenBrowsers,
} from "../base/ui"
import { SCREEN_BROWSERS_DIALOG, SCREEN_CODE_DIALOG } from "./dialogs"
import { kit } from "./kit"
import styles from "./LanScreen.module.css"

const COPIED_MS = 1500
const TICK_MS = 1000

// 番地 addr とポート port の画面の URL（IPv6 の番地は [] で囲む）
export const screenUrl = (addr: string, port: number): string =>
  `https://${addr.includes(":") ? `[${addr}]` : addr}:${port}`

// 短いコードの見せ方（3 桁ずつ空ける。例 482 913）
export const shownCode = (code: string): string => code.replace(/^(\d{3})(\d{3})$/, "$1 $2")

// 「ほかのマシンのブラウザから使う」の項目のビュー: 入口が設定に合わせ終えるまで、切り替えの横に回る印を出す
// （ファイアウォールで許可する前・許可が効かないときは、合わせ終えないので出さない）
export function LanScreenSetting({ label, value, onChange }: UserSettingControlProps<boolean>) {
  const t = useMessages(kit)
  const status = useHostStatus()
  const on = value === true
  const waiting =
    status !== NO_HOST_STATUS &&
    on !== status.screen.open &&
    status.screen.failed === "none" &&
    !(on && blockedByFirewall(status))
  return (
    <SettingRow label={label}>
      <span className={styles.toggle}>
        <Switch label={label} checked={on} onChange={onChange} />
        {waiting ? <span className={styles.spinner} role="status" aria-label={t("Waiting for the server")} /> : null}
      </span>
    </SettingRow>
  )
}

// 画面のポートが Windows のファイアウォールで許可されていないか（許可するまで開かない）
const blockedByFirewall = (status: HostEntrance): boolean =>
  status.screen.firewall === "absent" || status.screen.firewall === "ineffective"

// 入のときの行: 開いていれば画面のアドレス・コード・ブラウザ、開けなければ理由
export function LanScreenRows({ status }: { status: HostEntrance }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const screen = status.screen
  if (screen.failed === "port-in-use" || screen.wslProxy === "port-in-use")
    return (
      <p className={styles.note}>
        {t("Port {port} is used by another program", { port: screen.port === NO_PORT ? "" : screen.port })}
      </p>
    )
  if (screen.failed === "listen")
    return <p className={styles.note}>{t("Could not open the entrance for browsers on other machines")}</p>
  if (!screen.open || screen.port === NO_PORT) return null
  const port = screen.port
  return (
    <div className={styles.rows}>
      <SettingRow label={t("Screen address")}>
        <span className={styles.addrs}>
          {screen.addrs.map(a => (
            <CopyLine key={a} text={screenUrl(a, port)} />
          ))}
        </span>
      </SettingRow>
      <SettingRow label={t("Open on another machine")}>
        <ActionButton onClick={() => openDialog(SCREEN_CODE_DIALOG.id)}>{t("Show a code")}</ActionButton>
      </SettingRow>
      <SettingRow label={t("Browsers in use")}>
        <BrowserCount onList={() => openDialog(SCREEN_BROWSERS_DIALOG.id)} />
      </SettingRow>
    </div>
  )
}

// 使っているブラウザの数と［一覧］（数は描いたときに聞く。聞けなければ数を出さない）
function BrowserCount({ onList }: { onList: () => void }) {
  const t = useMessages(kit)
  const { list } = useScreenBrowsers()
  const [count, setCount] = useState<number | "unknown">("unknown")
  useEffect(() => {
    let live = true
    list().then(
      b => live && setCount(b.length),
      () => live && setCount("unknown"),
    )
    return () => {
      live = false
    }
  }, [list])
  return (
    <span className={styles.count}>
      {count !== "unknown" && <span>{t("{n} browsers", { n: count })}</span>}
      <ActionButton onClick={onList}>{t("List")}</ActionButton>
    </span>
  )
}

// 文字と［コピー］
function CopyLine({ text }: { text: string }) {
  return (
    <span className={styles.addr}>
      <code className={styles.url}>{text}</code>
      <CopyButton text={text} />
    </span>
  )
}

// text を写す［コピー］（押すと、字を COPIED_MS の間だけ、書けたか書けなかったかに替える）
function CopyButton({ text }: { text: string }) {
  const t = useMessages(kit)
  const copyText = useCopyText()
  const [copied, setCopied] = useState<"none" | "done" | "failed">("none")
  useEffect(() => {
    if (copied === "none") return
    const timer = setTimeout(() => setCopied("none"), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <ActionButton
      onClick={() =>
        void copyText(text).then(
          () => setCopied("done"),
          () => setCopied("failed"),
        )
      }
    >
      {t(COPY_LABELS[copied])}
    </ActionButton>
  )
}

const COPY_LABELS = { none: "Copy", done: "Copied", failed: "Could not copy" } as const

type Asked = { state: "asking" } | { state: "got"; code: ScreenCode } | { state: "failed" }

// コードのダイアログ
export function ScreenCodeDialog(_: DialogProps) {
  const t = useMessages(kit)
  const status = useHostStatus()
  const { code } = useScreenBrowsers()
  const back = useOpenSettings(kit.name("settings"))
  const [asked, setAsked] = useState<Asked>({ state: "asking" })
  const [round, setRound] = useState(0)
  const now = useTick()
  // biome-ignore lint/correctness/useExhaustiveDependencies: ［もう一度出す］で round が替わったら出し直す
  useEffect(() => {
    let live = true
    setAsked({ state: "asking" })
    code().then(
      c => live && setAsked({ state: "got", code: c }),
      () => live && setAsked({ state: "failed" }),
    )
    return () => {
      live = false
    }
  }, [code, round])
  const screen = status === NO_HOST_STATUS ? undefined : status.screen
  const addr = screen?.addrs[0]
  const url = addr !== undefined && screen && screen.port !== NO_PORT ? screenUrl(addr, screen.port) : ""
  const left = asked.state === "got" ? Math.max(0, Date.parse(asked.code.expiry) - now) : 0
  return (
    <Dialog
      title={t("Open on another machine")}
      width={640}
      onClose={back}
      actions={<ActionButton onClick={back}>{t("Close")}</ActionButton>}
    >
      <ol className={styles.steps}>
        <li>
          {url ? (
            <span className={styles.step}>
              <TextAround text={t("In a browser on the other machine, open {url}")} part="url">
                <code className={styles.url}>{url}</code>
              </TextAround>
              <CopyButton text={url} />
            </span>
          ) : (
            t("In a browser on the other machine, open the screen address")
          )}
        </li>
        <li>{t("If it says the connection is not secure, go on from the details")}</li>
        <li>{t("Type this code in the box shown")}</li>
      </ol>
      {asked.state === "failed" && <p className={styles.note}>{t("Could not ask the server")}</p>}
      {asked.state === "got" && left > 0 && (
        <div className={styles.code}>
          <span className={styles.digits}>{shownCode(asked.code.code)}</span>
          <span className={styles.left}>{t("Expires in {time}", { time: minutesSeconds(left) })}</span>
        </div>
      )}
      {(asked.state === "failed" || (asked.state === "got" && left === 0)) && (
        <div className={styles.code}>
          {asked.state === "got" && <span className={styles.left}>{t("The code has expired")}</span>}
          <ActionButton onClick={() => setRound(r => r + 1)}>{t("Show a new code")}</ActionButton>
        </div>
      )}
    </Dialog>
  )
}

// 毎秒の今の時刻（ミリ秒）
function useTick(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [])
  return now
}

// 残り ms を「4:52」の形に
export const minutesSeconds = (ms: number): string => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

type Listed = { state: "asking" } | { state: "got"; browsers: readonly BrowserInUse[] } | { state: "failed" }

// ブラウザの一覧のダイアログ
export function ScreenBrowsersDialog(_: DialogProps) {
  const t = useMessages(kit)
  const { list, revoke } = useScreenBrowsers()
  const back = useOpenSettings(kit.name("settings"))
  const [listed, setListed] = useState<Listed>({ state: "asking" })
  const [round, setRound] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 取り消したら round が替わり、読み直す
  useEffect(() => {
    let live = true
    list().then(
      browsers => live && setListed({ state: "got", browsers }),
      () => live && setListed({ state: "failed" }),
    )
    return () => {
      live = false
    }
  }, [list, round])
  const remove = (id: string) =>
    void revoke(id).then(
      () => setRound(r => r + 1),
      () => setListed({ state: "failed" }),
    )
  return (
    <Dialog
      title={t("Browsers in use")}
      width={640}
      onClose={back}
      actions={<ActionButton onClick={back}>{t("Close")}</ActionButton>}
    >
      {listed.state === "failed" && <p className={styles.note}>{t("Could not ask the server")}</p>}
      {listed.state === "got" && (
        <table className={styles.browsers}>
          <thead>
            <tr>
              <th>{t("Browser")}</th>
              <th>{t("Opened from")}</th>
              <th>{t("Last used")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {listed.browsers.map(b => (
              <tr key={b.id}>
                <td>
                  {b.browser !== NOT_TOLD && b.os !== NOT_TOLD
                    ? t("{browser} ({os})", { browser: b.browser, os: b.os })
                    : b.browser !== NOT_TOLD
                      ? b.browser
                      : b.os !== NOT_TOLD
                        ? b.os
                        : t("Unknown browser")}
                  {b.current && <span className={styles.current}>{t("This browser")}</span>}
                </td>
                <td>{b.from === ON_THIS_MACHINE ? t("This machine") : b.from}</td>
                <td>
                  <Elapsed at={b.used} />
                </td>
                <td className={styles.revoke}>
                  <ActionButton onClick={() => remove(b.id)}>{t("Revoke")}</ActionButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className={styles.note}>
        {t("Revoking closes the screen in that browser, and it cannot be used until a code is typed again")}
      </p>
    </Dialog>
  )
}
