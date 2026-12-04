// 設定カテゴリ「ネットワーク」: ホスト名とほかのホストとつなぐかの項目。つなぐが入なら、待ち受けアドレス（番地ごとに［コピー］）とこのホストの鍵の印か、
// 入口を開けなかった理由の 1 行（覚えたポートが使われていれば［別のポートにする］。確かめのダイアログを開く）。その下に、AI 用ホストリストに載せるこのホストのワークルーム
// （全部か 5 件。つなぐが切でも出す）。そのうえ NAT の WSL では WSLプロキシの稼働中・非稼働の札（「？」に訳。立たなかった・止まったら［立て直す］、Windows でポートが使われていれば［別のポートにする］）。
// 稼働中は、待ち受けアドレスに WSLプロキシの番地（Windows の LAN の番地）を出す。WSL で WSLプロキシが稼働していないときは、
// このホストから相手の待ち受けアドレスを入れてつなぐ案内と、開くと出る、相手からも見つけられるようにする手引き。
// Windows で直に動くときは、つなぐの下にファイアウォールの［許可する｜許可しない］（許可している間だけ入口を開き、待ち受けアドレスを出す）。
// 一番下に、ほかのマシンのブラウザから使うかの項目と、入のときの行（LanEntrance.tsx）。つなぐが切でこちらが入なら、WSLプロキシの札とファイアウォールの行はこの項目の下に出す
// （1 回の許可で、ホストどうしの入口と画面の入口の両方のポートを許可する）
import { useState } from "react"
import { type LISTED_WORKROOMS, NOT_SET } from "../../../plugin-api"
import { type UserSettingControlProps, useActions, useMessages, useSettings } from "../../../plugin-api/ui"
import {
  ActionButton,
  Choices,
  ChoiceText,
  CopyButton,
  HelpButton,
  type HostEntrance,
  MAC_FIREWALL_NOT_BLOCKING,
  NO_FIREWALL,
  NO_HOST_STATUS,
  NO_PORT,
  NO_WSL_PROXY,
  SettingRow,
  Switch,
  TextAround,
  TextSettingControl,
  UserSettings,
  useAskHosts,
  useHostStatus,
  useUserNameGuard,
} from "../../base/ui"
import { PORT_REPICK_DIALOG } from "../dialogs"
import { kit } from "../kit"
import { shownHostKey } from "../other-hosts/hosts"
import { CONNECT_HOSTS, HOST_NAME, LAN_SCREEN, LISTED_WORKROOMS_SETTING } from "../settings"
import { LanEntranceRows } from "./LanEntrance"
import styles from "./NetworkCategory.module.css"

export function NetworkCategory() {
  const t = useMessages(kit)
  const got = useHostStatus()
  const { values } = useSettings()
  const on = values[CONNECT_HOSTS.id] === true
  const screenOn = values[LAN_SCREEN.id] === true
  const { openDialog } = useActions()
  const [firewallAsking, setFirewallAsking] = useState<FirewallAsking>("none")
  if (got === NO_HOST_STATUS)
    return <UserSettings settings={[HOST_NAME.id, CONNECT_HOSTS.id, LISTED_WORKROOMS_SETTING.id, LAN_SCREEN.id]} />
  const lanParts = (
    <>
      <WslProxyNote status={got} />
      <MacFirewallNote status={got} />
      <FirewallSetting
        status={got}
        connect={on}
        screen={screenOn}
        asking={firewallAsking}
        setAsking={setFirewallAsking}
      />
    </>
  )
  const screenPart = (
    <div className={styles.screen}>
      <UserSettings settings={[LAN_SCREEN.id]} />
      {!on && screenOn && lanParts}
      {screenOn && firewallAsking !== "deny" && <LanEntranceRows status={got} />}
    </div>
  )
  if (!on)
    return (
      <>
        <UserSettings settings={[HOST_NAME.id, CONNECT_HOSTS.id, LISTED_WORKROOMS_SETTING.id]} />
        {screenPart}
      </>
    )
  const status = got
  const proxied = status.wslProxy === "running" && status.wslProxyAddrs.length > 0
  const addrs = proxied ? status.wslProxyAddrs : status.addrs
  return (
    <>
      <UserSettings settings={[HOST_NAME.id, CONNECT_HOSTS.id]} />
      {lanParts}
      {status.open && firewallAsking !== "deny" && (
        <div className={styles.rows}>
          <SettingRow label={t("Listening at")}>
            <span className={styles.addrs}>
              {addrs.map(a => (
                <Address key={a} text={`${a}:${status.port}`} />
              ))}
            </span>
          </SettingRow>
          <SettingRow label={t("Host key")}>
            <code className={styles.key}>{shownHostKey(status.hostId)}</code>
          </SettingRow>
        </div>
      )}
      <UserSettings settings={[LISTED_WORKROOMS_SETTING.id]} />
      {status.failed === "port-in-use" && (
        <p className={`${styles.note} ${styles.taken}`}>
          {t("Port {port} is used by another program", { port: status.port === NO_PORT ? "" : status.port })}
          <ActionButton onClick={() => openDialog(PORT_REPICK_DIALOG.id, { entrance: "hosts" })}>
            {t("Use another port")}
          </ActionButton>
        </p>
      )}
      {status.failed === "listen" && <p className={styles.note}>{t("Could not open the entrance for other hosts")}</p>}
      {status.wsl &&
        status.port !== NO_PORT &&
        status.wslProxy !== "running" &&
        status.wslProxy !== "not-listening" && <WslGuide port={status.port} />}
      {screenPart}
    </>
  )
}

// ファイアウォールの行: ［許可する｜許可しない］と、公衆 LAN での許可を勧めない注意の行。許可しようとしてつなげなければ、理由を分けずに赤い 1 行を
// 切り替えのすぐ下（注意の行の上）に出す。
// 押すと UAC が出て、答えるまで切り替えを押せない（押した側を見せておく）。効かない様子は「許可しない」の側に置き、押せば試し直す
// 取り消しを頼んでいる間は、待ち受けアドレスを出さない（もう受けないので、コピーさせない）。
// 様子は、入にしている入口（connect はホストどうし、screen は画面）のポートのうち一番悪い物（効かない・許可していない・許可している の順）。どれかが許可されていなければ、許可を押し直せる
type FirewallAsking = "allow" | "deny" | "none"

// Mac のファイアウォールが matomezu を止めているとはっきり読めた間だけ、それと、システム設定での直し方を出す（切り替えは置かない。OS がコマンドからの書き換えを受け付けないため）
function MacFirewallNote({ status }: { status: HostEntrance }) {
  const t = useMessages(kit)
  if (status.macFirewall === MAC_FIREWALL_NOT_BLOCKING) return null
  const fix =
    status.macFirewall === "block-all"
      ? t("In System Settings > Network > Firewall > Options, turn off Block all incoming connections")
      : t("In System Settings > Network > Firewall > Options, set matomezu to Allow incoming connections")
  return (
    <div className={styles.rows}>
      <SettingRow label={t("Firewall setting")} help={fix}>
        <p className={styles.danger}>
          {t("The macOS firewall stops connections to matomezu. Other hosts cannot reach it")}
        </p>
      </SettingRow>
    </div>
  )
}

function FirewallSetting({
  status,
  connect,
  screen,
  asking,
  setAsking,
}: {
  status: HostEntrance
  connect: boolean
  screen: boolean
  asking: FirewallAsking
  setAsking: (a: FirewallAsking) => void
}) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  const [failed, setFailed] = useState(false)
  if (status.firewall === NO_FIREWALL) return null
  const firewall = worstFirewall([
    ...(connect ? [status.firewall] : []),
    ...(screen && status.lan.firewall !== NO_FIREWALL ? [status.lan.firewall] : []),
  ])
  const value = asking !== "none" ? asking : firewall === "allowed" ? "allow" : "deny"
  const set = (v: "allow" | "deny") => {
    setAsking(v)
    setFailed(false)
    void ask({ kind: "firewall", allow: v === "allow" })
      .catch(() => setFailed(true))
      .finally(() => setAsking("none"))
  }
  const busy = asking !== "none"
  return (
    <div className={styles.rows}>
      <SettingRow label={t("Firewall setting")} help={t("To talk with matomezu in the LAN, allow it")}>
        <span className={styles.firewall}>
          <TextAround text={t("{choice} matomezu")} part="choice">
            <Choices
              label={t("Firewall setting")}
              value={value}
              options={[
                {
                  value: "allow" as const,
                  label: t("Allow matomezu"),
                  icon: <ChoiceText>{t("Allow")}</ChoiceText>,
                  disabled: busy,
                },
                {
                  value: "deny" as const,
                  label: t("Do not allow matomezu"),
                  icon: <ChoiceText>{t("Do not allow")}</ChoiceText>,
                  disabled: busy,
                },
              ]}
              onChange={set}
            />
          </TextAround>
          {busy ? <Waiting label={t("Waiting for Windows")} /> : null}
        </span>
      </SettingRow>
      {firewall === "ineffective" && !busy && (
        <p className={styles.danger}>{t("The allowance cannot take effect. Ask the person in charge")}</p>
      )}
      <p className={styles.warn}>{t("Allowing on a public LAN is not recommended")}</p>
      {failed && <p className={styles.danger}>{t("Could not ask the server")}</p>}
    </div>
  )
}

const FIREWALL_ORDER = ["ineffective", "absent", "allowed"] as const

// 規則の様子のうち一番悪い物（無ければ許可している）
export const worstFirewall = (states: readonly (typeof FIREWALL_ORDER)[number][]): (typeof FIREWALL_ORDER)[number] =>
  FIREWALL_ORDER.find(s => states.includes(s)) ?? "allowed"

function Address({ text }: { text: string }) {
  return (
    <span className={styles.addr}>
      <code>{text}</code>
      <CopyButton text={text} />
    </span>
  )
}

// ［立て直す］を出す WSLプロキシの様子（立たなかった・止まった。Windows の側を直したあとで試せるように）
const RESTARTABLE: ReadonlySet<string> = new Set(["stopped", "unavailable", "update-windows", "update-this", "listen"])

// WSLプロキシの札: 稼働中か非稼働かと、「？」に今の様子の訳。立たなかった・止まったら［立て直す］、Windows でポートが使われていれば［別のポートにする］。
// 立てている間（待つことは「ホストとつなぐ」の回る印が伝える）と、許可する前（利用者が決めるのは許可するかだけ）は出さない。ファイアウォールの行はこの札の下
function WslProxyNote({ status }: { status: HostEntrance }) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  const { openDialog } = useActions()
  const [failed, setFailed] = useState(false)
  if (status.wslProxy === NO_WSL_PROXY || status.wslProxy === "starting" || status.wslProxy === "not-listening")
    return null
  const label = t(status.wslProxy === "running" ? "WSL proxy running" : "WSL proxy not running")
  const port = status.port === NO_PORT ? "" : status.port
  const why = {
    running: t("Windows forwards the access to WSL"),
    unavailable: t("Install matomezu on Windows for the WSL proxy"),
    "update-windows": t("Match the versions of matomezu for the WSL proxy"),
    "update-this": t("Match the versions of matomezu for the WSL proxy"),
    "port-in-use": t("Port {port} is used on Windows", { port }),
    listen: t("The WSL proxy could not listen on Windows"),
    stopped: t("The WSL proxy on Windows stopped"),
  }[status.wslProxy]
  return (
    <p className={`${styles.note} ${styles.proxy}`}>
      {label}
      <HelpButton text={why} label={label} />
      {status.wslProxy === "port-in-use" && (
        <ActionButton onClick={() => openDialog(PORT_REPICK_DIALOG.id, { entrance: "hosts" })}>
          {t("Use another port")}
        </ActionButton>
      )}
      {RESTARTABLE.has(status.wslProxy) && (
        <ActionButton onClick={() => void ask({ kind: "restart-wsl-proxy" }).catch(() => setFailed(true))}>
          {t("Start the WSL proxy again")}
        </ActionButton>
      )}
      {failed && <span>{t("Could not ask the server")}</span>}
    </p>
  )
}

// WSL の案内: NAT の WSL は mDNS で見つからず、相手から届かない。このホストからつなげば、リバース接続で相手の頼みも届く。
// 相手からも見つけてつなげるようにするには、WSL のネットワークをミラーにし、Hyper-V のファイアウォールにポートを通す（matomezu は自動では設定しない。
// 効かせるのに WSL の起動し直しが要り、AI のセッションごと止まるため）
function WslGuide({ port }: { port: number }) {
  const t = useMessages(kit)
  const rule = `New-NetFirewallHyperVRule -Name matomezu -DisplayName matomezu -Direction Inbound -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts ${port}`
  return (
    <div className={styles.note}>
      <p>{t("On WSL, other machines cannot find this host")}</p>
      <p>{t("Pair from this host by typing where the other host listens, and both can use it")}</p>
      <details>
        <summary>{t("To let other machines find this host too")}</summary>
        <ol className={styles.steps}>
          <li>{t("In .wslconfig in your Windows user folder, add networkingMode=mirrored under [wsl2]")}</li>
          <li>
            {t("Run wsl --shutdown in PowerShell (everything in WSL stops, AI sessions too), then start WSL again")}
          </li>
          <li>
            {t("In PowerShell as administrator, let the port in through the Hyper-V firewall:")}
            <code className={styles.command}>{rule}</code>
          </li>
        </ol>
      </details>
    </div>
  )
}

// AI 用ホストリストに載せるこのホストのワークルームの項目のビュー: ［全部｜5 件］（既定の全部を選べば値を消す）
export function ListedWorkroomsSetting({
  label,
  value,
  onChange,
  onReset,
}: UserSettingControlProps<(typeof LISTED_WORKROOMS)[number]>) {
  const t = useMessages(kit)
  return (
    <SettingRow label={label}>
      <Choices
        label={label}
        value={value === NOT_SET ? "all" : value}
        options={[
          { value: "all" as const, label: t("All the workrooms"), icon: <ChoiceText>{t("All workrooms")}</ChoiceText> },
          {
            value: "recent" as const,
            label: t("The 5 workrooms that changed last"),
            icon: <ChoiceText>{t("5 recent workrooms")}</ChoiceText>,
          },
        ]}
        onChange={v => (v === "all" ? onReset() : onChange(v))}
      />
    </SettingRow>
  )
}

// 常駐の応えを待つ間に回る印
function Waiting({ label }: { label: string }) {
  return <span className={styles.spinner} role="status" aria-label={label} />
}

// 「ほかのホストとつなぐ」の項目のビュー: 入口が設定に合わせ終えるまで（Windows では規則を読み終えるまで）、切り替えの横に回る印を出す
export function ConnectHostsSetting({ label, value, onChange }: UserSettingControlProps<boolean>) {
  const t = useMessages(kit)
  const status = useHostStatus()
  const { guard, notice } = useUserNameGuard()
  const on = value === true
  const waiting = status !== NO_HOST_STATUS && status.connect !== on
  const change = (next: boolean) => guard({ [CONNECT_HOSTS.id]: next }, () => onChange(next))
  return (
    <SettingRow label={label}>
      <span className={styles.firewall}>
        <Switch label={label} checked={on} onChange={change} />
        {waiting ? <Waiting label={t("Waiting for the server")} /> : null}
      </span>
      {notice}
    </SettingRow>
  )
}

// ホスト名の項目のビュー: 空なら OS のホスト名を薄く出す
export function HostNameSetting(props: UserSettingControlProps<string>) {
  const status = useHostStatus()
  return <TextSettingControl {...props} placeholder={status !== NO_HOST_STATUS ? status.osHostName : undefined} />
}
