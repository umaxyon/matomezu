// 参加要求を受け入れるダイアログ: 受け入れたら、ようこそのダイアログに替える。
// 新しく始める（ワークルームの名前・鳥・配色を 1 度に決める。ワークルームを作って入れる）か、
// 引き継げるワークルーム（空室か、いる参加者が生きていないワークルーム）に入る（一覧から選ぶ。名前・鳥・配色はワークルームのまま）かを選ぶ（引き継げるワークルームがなければ、新しく始めるだけ）。
// 名前の初めは AI が頼んだ名前か元のセッション名。鳥は 5 羽から 1 つ（同じ鳥を何人に当ててもよい）、配色は 32 個から 1 つ（選ばなければ、鳥の元の配色）。配色を選ぶと、5 羽ともその配色に塗り替わる。
// 同じ名前のワークルームに、生きている参加者がいる間は決められない。名前が引き継げるワークルームと同じなら、最後に引き継ぐか、前のワークルームを消して新しく始めるかを確かめる。
// ワークルームを作る・いる参加者を外す・前のワークルームを消す・入れるは、1 つのアクション（participant-accept）で行う。
// ［キャンセル］は要求を終える（アクション participant-cancel。AI には、言われたら頼み直してよいと伝わる）。閉じる（Esc・×）だけなら要求は残る

import { useId, useState } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { PROBE_ARG, useActions, useAllowedOn, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { type Bird, birdPool, birdsOf } from "../birds"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton, controlClass, Field, Form, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { TextField } from "../text/TextField"
import { refusalToast } from "../utils/refusal"
import { dateTimeText } from "../utils/shown-time"
import { useNow } from "../utils/useNow"
import { useCanSend } from "../window-io/hooks"
import { PARTICIPANT_ACCEPT, PARTICIPANT_CANCEL, WORKROOM_NAME_MAX, type Workroom } from "."
import { BirdFaceView } from "./BirdFaceView"
import { BirdPalettePicks } from "./BirdPalettePicks"
import { PARTICIPANT_WELCOME_DIALOG } from "./dialogs"
import { useIsAlive, useParticipantLive, useParticipants, usePresenceOf, useWorkrooms } from "./hooks"
import { shownModelText } from "./live"
import { OwnBookContentsView } from "./OwnBookContentsView"
import styles from "./Participant.module.css"
import { Pick } from "./Pick"
import { type JoinMode, joinChoice, NO_SUBMIT, occupantOf, START_NEW, takeable } from "./workroom"

export function ParticipantJoinDialog({ args, onClose }: DialogProps<{ participant: string }>) {
  const t = useMessages(kit)
  const first = useParticipants().find(p => p.id === args.participant && p.state === "requested")
  return (
    <Dialog title={t("Join the workroom")} width={460} onClose={onClose}>
      {first ? <JoinForm participant={args.participant} onClose={onClose} /> : <p>{t("Already answered")}</p>}
    </Dialog>
  )
}

function JoinForm({ participant, onClose }: { participant: string; onClose: () => void }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, showToast, openDialog } = useActions()
  const participants = useParticipants()
  const rooms = useWorkrooms()
  const live = useParticipantLive()
  const isAlive = useIsAlive()
  const nowMs = useNow(30_000) // 生きているかは時が経つと変わる
  const first = participants.find(p => p.id === participant)
  const form = useId()
  const presenceOf = usePresenceOf()
  const quiet = takeable(rooms, participants, presenceOf, isAlive, nowMs)
  const asked = quiet.find(r => r.name === first?.wantedName)
  const [mode, setMode] = useState<JoinMode>(asked ? "takeover" : "new")
  const [pick, setPick] = useState<string | undefined>(asked?.id)
  // 確かめている途中の、引き継ぐワークルーム（無ければ、まだ確かめていない）
  const [confirming, setConfirming] = useState<{ target: Workroom; discardable: boolean } | undefined>(undefined)
  const [name, setName] = useState(first?.wantedName ?? first?.sessionName ?? "")
  const titleOf = useT() // 鳥の種類の名前は、値を足したプラグインの文言の鍵
  const kinds = birdsOf(catalog)
  const [bird, setBird] = useState<Bird>(birdPool(catalog)[0])
  const [palette, setPalette] = useState<string | undefined>(undefined)
  const trimmed = name.trim()
  const chosen = quiet.find(r => r.id === pick)
  const room = { name: trimmed, bird, ...(palette ? { palette } : {}) }
  const canSend = useCanSend()
  const allowedNew = useAllowedOn(
    PARTICIPANT_ACCEPT.id,
    { newWorkroom: { name: trimmed || PROBE_ARG, bird } },
    { record: participant },
  ).ok
  const allowedAccept = useAllowedOn(PARTICIPANT_ACCEPT.id, { workroom: PROBE_ARG }, { record: participant }).ok
  const choice = joinChoice({ mode, rooms, quiet, name, chosen, allowedNew, allowedAccept })
  const { inUse, sameQuiet } = choice
  const ready = choice.ready && canSend
  const refused = (done: Parameters<typeof refusalToast>[1]) =>
    showToast(refusalToast(catalog, done, kit.message("Could not answer the request")))
  const allowedCancel = useAllowedOn(PARTICIPANT_CANCEL.id, {}, { record: participant }).ok
  // ［キャンセル］: 要求を終える（断りと違い、AI は言われたら頼み直してよい）
  const cancel = () => {
    const done = perform(PARTICIPANT_CANCEL.id, {}, { record: participant })
    if (done.ok) onClose()
    else refused(done)
  }
  const finish = (done: ReturnType<typeof perform>) => {
    if (!done.ok) return refused(done)
    onClose()
    openDialog(PARTICIPANT_WELCOME_DIALOG.id, { participant })
  }
  // 受け入れは 1 つのアクションで行う（いる参加者を外す・捨てるワークルームを消す・作るまで全部通るか、全部断られる）
  const accept = (args: Parameters<typeof PARTICIPANT_ACCEPT.run>[1]) =>
    finish(perform(PARTICIPANT_ACCEPT.id, args, { record: participant }))
  const takeOver = (target: Workroom) => {
    const occupant = occupantOf(participants, target)?.id
    accept({ workroom: target.id, ...(occupant ? { occupant } : {}) })
  }
  const discardAndStartNew = (target: Workroom) => {
    const occupant = occupantOf(participants, target)?.id
    accept({ newWorkroom: room, discarding: { workroom: target.id, ...(occupant ? { occupant } : {}) } })
  }
  // OK: 名前が引き継げるワークルームと同じ、または一覧から選んだなら、最後に確かめる
  const submit = () => {
    const { submit: does } = choice
    if (does === START_NEW) accept({ newWorkroom: room })
    else if (does !== NO_SUBMIT) setConfirming({ target: does.confirm, discardable: does.discardable })
  }
  if (confirming) {
    const { target, discardable } = confirming
    const stillQuiet = quiet.some(r => r.id === target.id)
    return (
      <div className={styles.confirm}>
        <p>
          {t(discardable ? "Take over {name}, or discard it and start new?" : "Take over {name}?", {
            name: target.name,
          })}
        </p>
        <p className={styles.paletteName}>{t("Taking over keeps its name, bird and palette.")}</p>
        {/* 引き継がずに入り直すと、前のワークルーム自身のワーカーブックが完全に消える */}
        {discardable && (
          <div>
            <p className={styles.paletteName}>
              {t("Discarding deletes the previous workroom and starts a new one. This cannot be undone.")}
            </p>
            <OwnBookContentsView room={target.id} className={styles.paletteName} />
          </div>
        )}
        <div className={styles.buttons}>
          <ActionButton onClick={() => setConfirming(undefined)}>{t("Back")}</ActionButton>
          {discardable && (
            <ActionButton
              danger
              disabled={!stillQuiet || !allowedNew || !canSend}
              onClick={() => discardAndStartNew(target)}
            >
              {t("Discard and start new")}
            </ActionButton>
          )}
          <ActionButton primary disabled={!stillQuiet || !allowedAccept || !canSend} onClick={() => takeOver(target)}>
            {t("Take over")}
          </ActionButton>
        </div>
      </div>
    )
  }
  return (
    <Form id={form} ready={ready} onSubmit={submit}>
      {quiet.length > 0 && (
        <fieldset className={styles.modes} aria-label={t("Join the workroom")}>
          {(["new", "takeover"] as const).map(m => (
            <label key={m} className={styles.mode}>
              <input type="radio" name="join-mode" checked={mode === m} onChange={() => setMode(m)} />
              {t(m === "new" ? "Start new" : "Take over")}
            </label>
          ))}
        </fieldset>
      )}
      {mode === "takeover" ? (
        <Field label={t("Choose who to take over")}>
          {() => (
            <fieldset className={styles.takeable} aria-label={t("Choose who to take over")}>
              {quiet.map(r => {
                const who = occupantOf(participants, r)
                return (
                  <label
                    key={r.id}
                    className={styles.takeRow}
                    data-workroom={r.id}
                    {...(who ? { "data-participant": who.id } : {})}
                  >
                    <input type="radio" name="take-over" checked={r.id === pick} onChange={() => setPick(r.id)} />
                    <BirdFaceView bird={r.bird} {...(r.palette ? { palette: r.palette } : {})} size={32} />
                    <span className={styles.name}>
                      <EmojiText text={r.name} />
                    </span>
                    <span className={styles.detail}>
                      {who ? [who.ai, shownModelText(who, live[who.id]), who.env].join(" / ") : t("Empty room")}
                    </span>
                    <span className={styles.detail}>
                      {who?.joinedAt ? t("Joined {time}", { time: dateTimeText(who.joinedAt, lang) }) : ""}
                    </span>
                  </label>
                )
              })}
            </fieldset>
          )}
        </Field>
      ) : (
        <>
          <Field label={t("Workroom name")}>
            {id => (
              <>
                <TextField
                  id={id}
                  className={controlClass}
                  value={name}
                  maxLength={WORKROOM_NAME_MAX}
                  autoFocus
                  onChange={e => setName(e.target.value)}
                />
                {inUse && <Problem>{t("This name is in use")}</Problem>}
                {!inUse && sameQuiet && <Problem>{t("A quiet participant has this name")}</Problem>}
              </>
            )}
          </Field>
          <Field label={t("Bird")}>
            {() => (
              <fieldset className={`${styles.picks} ${styles.birdPicks}`} aria-label={t("Bird")}>
                {kinds.map(({ id: b, title }) => (
                  <Pick key={b} title={titleOf(title)} checked={b === bird} onPick={() => setBird(b)} group="bird">
                    <BirdFaceView bird={b} {...(palette ? { palette } : {})} size={48} />
                  </Pick>
                ))}
              </fieldset>
            )}
          </Field>
          <Field label={t("Palette")}>
            {() => <BirdPalettePicks bird={bird} palette={palette} onPick={setPalette} />}
          </Field>
        </>
      )}
      <div className={styles.buttons}>
        <ActionButton onClick={cancel} disabled={!allowedCancel || !canSend}>
          {t("Cancel")}
        </ActionButton>
        <ActionButton form={form} primary disabled={!ready}>
          {t("Accept")}
        </ActionButton>
      </div>
    </Form>
  )
}
