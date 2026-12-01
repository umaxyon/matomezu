// コントロールセンターの「ほかのホスト」の節（スロット below-participants に置く。「ホストとつなぐ」が入のときだけ）: 見出しの右に［↻］（つながりを確かめ直し、ワークルームの写しを取り直す）と、
// つながっていないホストがあるときだけ片付けのアイコン（つながらないホストを片付けるダイアログ）と、［＋］（ホストをつなぐのダイアログ）、
// ペアリングしたホストの行（▸ 開く、● つながっている・○ つながっていない、相手のアバター（無ければ人の絵）、利用者名（重なればホスト id の頭を添える）、AI 用ホストリストから隠したホストは右に薄い斜線の入った目、
// そのホストへの未配達のメッセージがあれば封筒と数（押すと未配達のメッセージのダイアログ）、右端に、そのホストの利用者へ郵便を書くボタン（ペンを添えた封筒。書くダイアログ））。名前を押すと、コントロールセンターの選んでいる物にし、フッタフレームに詳しい所が出る。
// ▸ を押すと行を開き、相手のワークルームの行（名前と作業中・空き、AI が生きていなければ薄くして応答なし。常駐が持つ相手の一覧の写しから。見るだけ）を出す。つながっていなければ「つながっていません」だけ。
// 節を出したときと［↻］を押したときに、ペアリングしたホストとつながっているかを常駐に確かめてもらう（つながっていれば常駐が写しも取り直す。間を置いて確かめ続けない）
import { useEffect, useState } from "react"
import { NO_STATE } from "../../plugin-api"
import {
  useActions,
  useAllowedOn,
  useMessages,
  useRecords,
  useSetPluginStateById,
  useSettings,
} from "../../plugin-api/ui"
import { LETTER_WRITE_DIALOG, NO_AVATAR } from "../base"
import {
  AvatarView,
  Band,
  ChevronIcon,
  type HostPeers,
  IconButton,
  LineIcon,
  NO_HOST_PEERS,
  Panel,
  type PeerLive,
  useAskHosts,
  useHostPeers,
  WriteMailIcon,
} from "../base/ui"
import { PICKED_STATE } from "./control-center-ids"
import { CLEAN_UP_HOSTS_DIALOG, HELD_MESSAGES_DIALOG, PAIRING_DIALOG } from "./dialogs"
import { hostRows, notConnected } from "./hosts"
import { EnvelopeIcon, EyeHiddenIcon, UnpairIcon } from "./icons"
import { kit } from "./kit"
import styles from "./OtherHosts.module.css"
import { PAIRED_HOST } from "./pairing"
import { CONNECT_HOSTS } from "./settings"

// 行のアバターの大きさ（上の参加者リストの鳥と同じ。px）
const AVATAR_SIZE = 22

// ペアリングしたホストの様子（まだ届いていなければ空）
export const pairedOf = (peers: HostPeers | typeof NO_HOST_PEERS): readonly PeerLive[] =>
  peers === NO_HOST_PEERS ? [] : peers.paired

export function OtherHosts({ picked }: { picked: { kind: string; id: string } | typeof NO_STATE }) {
  const on = useSettings().values[CONNECT_HOSTS.id] === true
  return on ? <Section picked={picked} /> : null
}

function Section({ picked }: { picked: { kind: string; id: string } | typeof NO_STATE }) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  const { openDialog } = useActions()
  // 書くダイアログはレターを下書きに入れるか送るので、新しいレターを作れなければボタンを出さない
  const writable = useAllowedOn("@matomezu/base:letter-keep", { title: "", body: "" }).ok
  const setById = useSetPluginStateById()
  const records = useRecords(PAIRED_HOST.id, { where: [] })
  const rows = hostRows(records, pairedOf(useHostPeers()))
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpened(now => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  useEffect(() => {
    void ask({ kind: "check" }).catch(() => {})
  }, [ask])
  return (
    <Panel className={styles.section}>
      <Band spread>
        <h2 className={styles.heading}>{t("Other hosts")}</h2>
        <span className={styles.tools}>
          <IconButton
            small
            label={t("Check the hosts again")}
            onClick={() => void ask({ kind: "check" }).catch(() => {})}
          >
            <LineIcon size={12} stroke={2}>
              <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v6h-6" />
            </LineIcon>
          </IconButton>
          {notConnected(rows).length > 0 ? (
            <IconButton
              small
              label={t("Clean up hosts that are not connected")}
              onClick={() => openDialog(CLEAN_UP_HOSTS_DIALOG.id)}
            >
              <UnpairIcon size={12} />
            </IconButton>
          ) : null}
          <IconButton small label={t("Pair with a host")} onClick={() => openDialog(PAIRING_DIALOG.id)}>
            <LineIcon size={12} stroke={2}>
              <path d="M12 5v14M5 12h14" />
            </LineIcon>
          </IconButton>
        </span>
      </Band>
      {rows.length === 0 ? <p className={styles.note}>{t("No paired hosts")}</p> : null}
      <ul className={styles.rows}>
        {rows.map(row => (
          <li
            key={row.record.id}
            className={styles.row}
            data-selected={picked !== NO_STATE && picked.kind === PAIRED_HOST.id && picked.id === row.record.id}
            data-paired-host={row.record.hostId}
          >
            <div className={styles.line}>
              <button
                type="button"
                className={styles.open}
                aria-expanded={opened.has(row.record.id)}
                aria-label={t("Workrooms of {name}", { name: row.label })}
                onClick={() => toggle(row.record.id)}
              >
                <ChevronIcon size={12} />
              </button>
              <button
                type="button"
                className={styles.pick}
                onClick={() => setById(PICKED_STATE, { kind: PAIRED_HOST.id, id: row.record.id })}
              >
                <span
                  className={styles.dot}
                  data-connected={row.live?.state === "connected"}
                  role="img"
                  aria-label={row.live?.state === "connected" ? t("Connected") : t("Not connected")}
                />
                <AvatarView asset={row.record.avatar ?? NO_AVATAR} size={AVATAR_SIZE} />
                <span className={styles.name}>{row.userLabel}</span>
                {row.record.listed === "hidden" ? (
                  <span className={styles.hidden} role="img" aria-label={t("Hidden from the host list for AIs")}>
                    <EyeHiddenIcon size={12} />
                  </span>
                ) : null}
              </button>
              {row.live && row.live.heldMessages.length > 0 ? (
                <button
                  type="button"
                  className={styles.held}
                  title={t("{count} undelivered messages", { count: row.live.heldMessages.length })}
                  aria-label={t("{count} undelivered messages", { count: row.live.heldMessages.length })}
                  onClick={() => openDialog(HELD_MESSAGES_DIALOG.id, { pairedHost: row.record.id })}
                >
                  <EnvelopeIcon />
                  {row.live.heldMessages.length}
                </button>
              ) : null}
              {writable && (
                <button
                  type="button"
                  className={styles.write}
                  title={t("Write mail to {name}", { name: row.userLabel })}
                  aria-label={t("Write mail to {name}", { name: row.userLabel })}
                  onClick={() => openDialog(LETTER_WRITE_DIALOG.id, { addressee: row.record.hostId })}
                >
                  <WriteMailIcon />
                </button>
              )}
            </div>
            {opened.has(row.record.id) ? <Workrooms live={row.live} /> : null}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

// 開いたホストの行の下: 相手のワークルームの行（見るだけ）。そこにいる AI が生きていなければ、行を薄くして「応答なし」を添える。つながっていなければ「つながっていません」だけ
function Workrooms({ live }: { live: PeerLive | undefined }) {
  const t = useMessages(kit)
  if (live?.state !== "connected") return <p className={styles.rooms}>{t("Not connected now")}</p>
  if (live.workrooms.length === 0) return <p className={styles.rooms}>{t("No AI is in a workroom")}</p>
  return (
    <ul className={styles.rooms} aria-label={t("Workrooms of {name}", { name: live.label })}>
      {live.workrooms.map(w => (
        <li key={w.name} className={styles.room} data-lapsed={w.alive === "lapsed"}>
          <span className={styles.roomName}>{w.name}</span>
          {w.activity === "unknown" && w.alive !== "lapsed" ? null : (
            <span className={styles.activity}>
              {[
                ...(w.activity === "unknown" ? [] : [w.activity === "working" ? t("Working") : t("Idle")]),
                ...(w.alive === "lapsed" ? [t("Not responding")] : []),
              ].join(" · ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}
