// 許可の問いのダイアログ: だれの、何の操作かと、その中身を全部見せ、その 1 回を許すか断る。閉じるだけなら答えない（しおりと「?」は残る）。
// 答えると、続けて次の問い（ほかの参加者の物も、古い順）を出し、無ければ閉じる。見せている問いが画面の外で終わったら（端末で答えた・待つのをやめた）閉じる。
// 押せるのは、中身を出して READ_MS たってから（答えた続きの 2 度押しで、見ていない次の問いを許さないように）
import { useEffect, useState } from "react"
import type { PermissionAsk, PermissionCall } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { TextField } from "../text/TextField"
import { useAnswerPermission, useParticipants, useReadPermissionCall, useWorkrooms } from "./hooks"
import styles from "./PermissionAskDialog.module.css"

const READ_MS = 500

const KIND_TITLES = {
  command: "Run a command",
  edit: "Edit a file",
  tool: "Use a tool",
} as const satisfies Record<PermissionCall["kind"], string>

export function PermissionAskDialog({ args, onClose }: DialogProps<{ ask: string }>) {
  const asks = useMatomezuState(s => s.permissionAsks)
  const [shown, setShown] = useState(args.ask)
  const ask = asks.find(a => a.id === shown)
  // 答えを渡している間は、問いが並びから消えても、次を決めるまで閉じない
  const [answering, setAnswering] = useState(false)
  const gone = ask === undefined && !answering
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  const others = asks.filter(a => a.id !== shown)
  const next = others[0]
  if (ask === undefined && !answering) return null
  return (
    <Asked
      key={shown}
      id={shown}
      ask={ask}
      others={others.length}
      onAnswering={setAnswering}
      onAnswered={() => {
        setAnswering(false)
        if (next === undefined) onClose()
        else setShown(next.id)
      }}
      onClose={onClose}
    />
  )
}

function Asked({
  id,
  ask,
  others,
  onAnswering,
  onAnswered,
  onClose,
}: {
  id: string
  ask: PermissionAsk | undefined
  others: number
  onAnswering: (answering: boolean) => void
  onAnswered: () => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const read = useReadPermissionCall()
  const answer = useAnswerPermission()
  const [participant] = useState(ask?.participant)
  const who = useParticipants().find(p => p.id === participant)
  const room = useWorkrooms().find(r => r.id === who?.workroom)
  const [call, setCall] = useState<PermissionCall>()
  const [ready, setReady] = useState(false)
  const [reason, setReason] = useUnfinishedText(kit, { form: `permission-decline:${id}` }, "")
  const [problem, setProblem] = useState<"none" | "read" | "answer">("none")
  useEffect(() => {
    let live = true
    read(id).then(
      got => {
        if (!live) return
        if (got === undefined) onClose()
        else setCall(got)
      },
      () => {
        if (live) setProblem("read")
      },
    )
    return () => {
      live = false
    }
  }, [read, id, onClose])
  useEffect(() => {
    if (call === undefined) return
    const timer = setTimeout(() => setReady(true), READ_MS)
    return () => clearTimeout(timer)
  }, [call])
  const decide = (decision: "allow" | "deny") => {
    const message = reason.trim()
    setReady(false)
    setProblem("none")
    onAnswering(true)
    answer(id, { decision, ...(decision === "deny" && message !== "" ? { message } : {}) }).then(onAnswered, () => {
      onAnswering(false)
      setReady(true)
      setProblem("answer")
    })
  }
  const names = { name: room?.name ?? "", ai: who?.ai ?? "" }
  return (
    <Dialog title={t("An AI asks for permission")} width={560} onClose={onClose}>
      <p className={styles.who}>
        <EmojiText text={call?.subagent ? t("A subagent of {name} ({ai})", names) : t("{name} ({ai})", names)} />
      </p>
      {call === undefined ? null : <Call call={call} />}
      {problem === "read" ? <p className={styles.warn}>{t("The question could not be read")}</p> : null}
      <TextField
        className={styles.reason}
        value={reason}
        aria-label={t("Reason to decline")}
        placeholder={t("Reason to decline (optional, told to the AI)")}
        onChange={e => setReason(e.target.value)}
      />
      {problem === "answer" ? <p className={styles.warn}>{t("The answer could not be sent")}</p> : null}
      <div className={styles.buttons}>
        <span className={styles.others}>{others > 0 ? t("{count} other questions", { count: others }) : null}</span>
        <ActionButton disabled={!ready} onClick={() => decide("deny")}>
          {t("Decline")}
        </ActionButton>
        <ActionButton disabled={!ready} onClick={() => decide("allow")}>
          {t("Allow this once")}
        </ActionButton>
      </div>
    </Dialog>
  )
}

function Call({ call }: { call: PermissionCall }) {
  const t = useMessages(kit)
  return (
    <>
      <p className={styles.kind}>{t(KIND_TITLES[call.kind])}</p>
      {call.name ? (
        <p className={styles.about}>
          <EmojiText text={call.name} />
        </p>
      ) : null}
      {call.reason ? (
        <p className={styles.about}>
          <EmojiText text={call.reason} />
        </p>
      ) : null}
      <pre className={styles.text}>{call.kind === "edit" ? <Changes text={call.text} /> : call.text}</pre>
      {call.extra ? <pre className={styles.extra}>{call.extra}</pre> : null}
    </>
  )
}

// 編集の変わる所: 消える行（-）と足す行（+）の地に色を付ける
function Changes({ text }: { text: string }) {
  return text.split("\n").map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 行は並べ替わらない
    <span key={i} className={styles.line} data-mark={line[0] === "-" ? "removed" : line[0] === "+" ? "added" : "same"}>
      {`${line}\n`}
    </span>
  ))
}
