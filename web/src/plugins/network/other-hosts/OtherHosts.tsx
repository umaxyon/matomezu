// コントロールセンターの「ほかのホスト」の節（スロット side-column に置く。「ホストとつなぐ」が入のときだけ）: 見出しの右に［↻］（つながりを確かめ直し、ワークルームの写しを取り直す）と、
// つながっていないホストがあるときだけ片付けのアイコン（つながらないホストを片付けるダイアログ）と、［＋］（ホストをつなぐのダイアログ）、
// ペアリングしたホストの行（▸ 開く、● つながっている・○ つながっていない、相手のアバター（無ければ人の絵）、利用者名（重なればホスト id の頭を添える）とその下に画面のポート（同じ機の常駐を見分ける）、AI 用ホストリストから隠したホストは右に薄い斜線の入った目、
// そのホストへの未配達のメッセージがあれば封筒と数（押すと未配達のメッセージのダイアログ）、右端に、そのホストの利用者へ郵便を書くボタン（ペンを添えた封筒。書くダイアログ））。名前を押すと、コントロールセンターの選んでいる物にし、フッタフレームに詳しい所が出る。
// ▸ を押すと行を開き、相手のワークルームの行（名前と作業中・空き、AI が生きていなければ薄くして応答なし。常駐が持つ相手の一覧の写しから。見るだけ）を出す。つながっていなければ「つながっていません」だけ。
// 節を出したときと［↻］を押したときに、ペアリングしたホストとつながっているかを常駐に確かめてもらう（つながっていれば常駐が写しも取り直す。間を置いて確かめ続けない）
import { type ReactNode, useEffect, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { useActions, useMessages, useSetPluginStateById, useSettings } from "../../../plugin-api/ui"
import { NO_AVATAR, OUTBOX_LETTER_WRITE_DIALOG } from "../../base"
import {
  AvatarView,
  Band,
  ChevronIcon,
  HiddenPaneScope,
  IconButton,
  LineIcon,
  OneLineText,
  Panel,
  type PeerLive,
  pickedRowProps,
  useAskHosts,
  useOutboxLetterWritable,
  useScreenRegionRef,
  WriteMailIcon,
} from "../../base/ui"
import { PICKED_STATE } from "../control-center-ids"
import { CLEAN_UP_HOSTS_DIALOG, HELD_MESSAGES_DIALOG, PAIRING_DIALOG } from "../dialogs"
import { EnvelopeIcon, EyeHiddenIcon, UnpairIcon } from "../icons"
import { kit } from "../kit"
import { PAIRED_HOST } from "../pairing"
import { CONNECT_HOSTS } from "../settings"
import { notConnected } from "./hosts"
import styles from "./OtherHosts.module.css"
import { ScreenPortNote } from "./ScreenPortNote"
import { useHostRows } from "./useHostRows"

// 行のアバターの大きさ（上の参加者リストの鳥と同じ。px）
const AVATAR_SIZE = 22

type HostProps = { peopleHidden: boolean; picked: { kind: string; id: string } | typeof NO_STATE }

export function OtherHosts(props: HostProps) {
  const on = useSettings().values[CONNECT_HOSTS.id] === true
  return on ? <Section {...props} /> : null
}

function Section({ picked, peopleHidden }: HostProps) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  const { openDialog } = useActions()
  const writable = useOutboxLetterWritable()
  const setById = useSetPluginStateById()
  const rows = useHostRows()
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setOpened(now => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const isPicked = (id: string) => picked !== NO_STATE && picked.kind === PAIRED_HOST.id && picked.id === id
  useEffect(() => {
    void ask({ kind: "check" }).catch(() => {})
  }, [ask])
  return (
    <Panel inert={peopleHidden} className={styles.section}>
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
      <HiddenPaneScope shown={!peopleHidden}>
        <HostRows>
          {rows.map(row => (
            <li
              key={row.record.id}
              className={styles.row}
              data-selected={isPicked(row.record.id)}
              {...pickedRowProps(isPicked(row.record.id))}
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
                  <span className={styles.names}>
                    <OneLineText className={styles.name} text={row.userLabel} />
                    <ScreenPortNote live={row.live} short className={styles.rowScreenPort} />
                  </span>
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
                <button
                  type="button"
                  className={styles.write}
                  title={t("Write mail to {name}", { name: row.userLabel })}
                  aria-label={t("Write mail to {name}", { name: row.userLabel })}
                  disabled={!writable}
                  onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { addressee: row.record.hostId })}
                >
                  <WriteMailIcon />
                </button>
              </div>
              {opened.has(row.record.id) ? <Workrooms live={row.live} /> : null}
            </li>
          ))}
        </HostRows>
      </HiddenPaneScope>
    </Panel>
  )
}

// ペアリングしたホストの行の並び（スクロールする画面区画）
function HostRows({ children }: { children: ReactNode }) {
  return (
    <ul ref={useScreenRegionRef(kit.name("paired-host-rows"))} className={styles.rows}>
      {children}
    </ul>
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
          <OneLineText className={styles.roomName} text={w.name} />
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
