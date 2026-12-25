// 未配達のメッセージのダイアログ（「ほかのホスト」の行の封筒から開く）: このホストの AI がそのホストへ送って届かず、このホストが送り直しを待つ物を送った順に、
// 1 通ずつ「送り手 → 送り先」・本文の頭・送ってからの時間と［捨てる］（捨てると、送り手の AI に届かなかった事が知らされる）。
// 届いた物・捨てた物は一覧から消え、無くなったら一言を出す。ホストが居なくなっていれば、すぐ閉じる。
// 上に、最後に送ったとき届かなかった理由を出す（まだ送っていなければ出さない。相手に画面が無ければ、確かめる画面の URL も。届くとは約束しない）
import type { ReactNode } from "react"
import { type DialogProps, useMessages } from "../../../plugin-api/ui"
import {
  ActionButton,
  Elapsed,
  EmojiText,
  type HeldWhy,
  NOT_TOLD,
  OneLineText,
  useAskHosts,
  useScreenRegionRef,
} from "../../base/ui"
import { kit } from "../kit"
import styles from "../Pairing.module.css"
import { HostDialog } from "./HostDialog"

export function HeldMessagesDialog({ args, onClose }: DialogProps<{ pairedHost: string }>) {
  const t = useMessages(kit)
  const ask = useAskHosts()
  return (
    <HostDialog pairedHost={args.pairedHost} title={t("Undelivered messages")} width={520} onClose={onClose}>
      {row => {
        const messages = row.live?.heldMessages ?? []
        return (
          <>
            {messages.length > 0 && row.live && row.live.heldWhy !== NOT_TOLD ? (
              <HeldWhyNote why={row.live.heldWhy} />
            ) : null}
            <p className={styles.muted}>
              {t("They are sent again when this host connects with that host (dropped after 24 hours)")}
            </p>
            {messages.length === 0 ? (
              <p className={styles.muted}>{t("No undelivered messages")}</p>
            ) : (
              <HeldList>
                {messages.map(m => (
                  <li key={m.id} className={styles.heldRow}>
                    <span className={styles.heldText}>
                      <span className={styles.name}>
                        <EmojiText text={`${m.from} → ${m.to}`} />
                      </span>
                      <OneLineText className={styles.gist} text={m.gist} />
                    </span>
                    <span className={styles.when}>
                      <Elapsed at={m.sentAt} />
                    </span>
                    <ActionButton
                      danger
                      onClick={() => void ask({ kind: "drop-held", host: row.record.hostId, id: m.id }).catch(() => {})}
                    >
                      {t("Drop")}
                    </ActionButton>
                  </li>
                ))}
              </HeldList>
            )}
            <div className={styles.buttons}>
              <ActionButton onClick={onClose}>{t("Close")}</ActionButton>
            </div>
          </>
        )
      }}
    </HostDialog>
  )
}

// HeldList は、未配達のメッセージの並び（スクロールする画面区画。画面区画は、ダイアログの中で描く部品だけが名乗れる）
function HeldList({ children }: { children: ReactNode }) {
  return (
    <ul ref={useScreenRegionRef(kit.name("held-messages"))} className={styles.held}>
      {children}
    </ul>
  )
}

// HeldWhyNote は、未配達のメッセージが最後に届かなかった理由 why の囲み
function HeldWhyNote({ why }: { why: HeldWhy }) {
  const t = useMessages(kit)
  if (why.kind !== "no-window") {
    return (
      <div className={styles.heldWhy} role="status">
        <span className={styles.heldWhyTitle}>
          {why.kind === "no-answer"
            ? t("That host did not answer, so they have not arrived")
            : t("That host could not be reached, so they have not arrived")}
        </span>
      </div>
    )
  }
  return (
    <div className={styles.heldWhy} role="status">
      <span className={styles.heldWhyTitle}>
        {t("No matomezu screen was open on that host, so they have not arrived")}
      </span>
      <span>
        {why.screen === NOT_TOLD
          ? t(
              "On that host, check that the matomezu screen is open in a browser. If they still do not arrive, ask an AI",
            )
          : t("On that host, check that {screen} is open in a browser. If they still do not arrive, ask an AI", {
              screen: why.screen,
            })}
      </span>
    </div>
  )
}
