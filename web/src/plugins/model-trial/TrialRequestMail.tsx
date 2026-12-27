// 試験の頼みの郵便の、選んだ郵便の下の行（頼んだ AI・試す AI・理由と、掛かる物、［断る］［開始する］。始めたあとは、その成り行き）と、受信トレイの行の印
import { type ReactNode, useState } from "react"
import { NO_RECORD } from "../../plugin-api"
import {
  useActions,
  useAllowedOn,
  useMessages,
  useRecord,
  useRecords,
  useSettings,
  useUnfinishedText,
} from "../../plugin-api/ui"
import { numberText } from "../base"
import {
  ActionButton,
  controlClass,
  EmojiText,
  type MailActionsProps,
  MailDetails,
  MailMarkLabel,
  type MailMarkProps,
  PEER_UNKNOWN,
  Problem,
  TextField,
  useCanSend,
  useEnabledPlugins,
  usePairedHosts,
  useRefusalText,
  useWorkroomRows,
} from "../base/ui"
import { scoreOf, verdictOf } from "./grade"
import { useStartTrial, useTriedIn } from "./hooks"
import { kit } from "./kit"
import { type Outcome, PAIRED_HOST, REASON_MAX, REQUEST, type TrialRequest } from "./request"
import { TRIAL_REQUEST_DECLINE, TRIAL_REQUEST_GIVE_UP, TRIAL_REQUEST_SEND } from "./request-actions"
import { trialRequestMailOf } from "./request-mail"
import { WORKFLOW_RESULT } from "./results"
import styles from "./TrialRequestMail.module.css"
import { PROJECT } from "./trial"
import { candidatesOf, readinessOf } from "./venue"
import { TRIAL_VENUE_DIALOG } from "./venue-dialog"
import { CONDITION_WORDS, INTERRUPTION_WORDS, NOT_STARTED_WORDS, notStartedKind, VERDICT_WORDS } from "./words"
import { workflowScoreOf } from "./workflow-part"
import { lastConditionsOf } from "./workflow-rows"

// ペアリングしたホストの AI を試す頼みの、そのホストの今の様子と名前（様子がまだ分からなければ、頼んだときの名前）。このホストの AI なら name は空
function useHostOf({ target }: TrialRequest) {
  const paired = usePairedHosts().find(h => "host" in target && h.hostId === target.hostId)
  return { paired, name: "host" in target ? (paired?.alias ?? target.host) : "" }
}

const useRequestOf = (props: unknown) => useRecord(REQUEST.id, trialRequestMailOf(props)?.request ?? "")

export function TrialRequestMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const request = useRequestOf(mail.props)
  if (request === NO_RECORD) return null
  switch (request.state.kind) {
    case "asked":
      return <MailMarkLabel text={t("Waits for your OK")} tone="warn" />
    case "started":
      return <MailMarkLabel text={t("On trial")} tone="accent" />
    case "not-started":
      return <MailMarkLabel text={t("Did not start")} tone="warn" />
    case "ended":
      return <MailMarkLabel text={t("Trial ended")} tone="success" />
    case "closed":
      return <MailMarkLabel text={t(request.state.how === "declined" ? "Declined" : "Closed")} />
  }
}

export function TrialRequestActions({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const request = useRequestOf(mail.props)
  if (request === NO_RECORD) return <p className={styles.small}>{t("This request is no longer kept")}</p>
  return <Details request={request} mail={mail.id} />
}

function Details({ request, mail }: { request: TrialRequest; mail: string }) {
  const t = useMessages(kit)
  const { name } = request.target
  const host = useHostOf(request).name
  return (
    <MailDetails className={styles.request}>
      <dl className={styles.rows}>
        <dt>{t("Asked by")}</dt>
        <dd>
          <EmojiText text={request.asker} />
        </dd>
        <dt>{t("The AI to try")}</dt>
        <dd>
          <EmojiText text={host === "" ? name : t("{name} on {host}", { name, host })} />
        </dd>
        <dt>{t("Reason")}</dt>
        <dd className={styles.reason}>
          <EmojiText text={request.reason} />
        </dd>
        {request.project !== undefined && <TriedText project={request.project} />}
      </dl>
      <Course request={request} mail={mail} />
    </MailDetails>
  )
}

// 試す文のプロジェクトと、合格の条件（このプロジェクトで最後に試したときの物）
function TriedText({ project }: { project: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const record = useRecord(PROJECT, project)
  const { conditions } = useTried(project)
  return (
    <>
      <dt>{t("The text to try")}</dt>
      <dd>
        <EmojiText text={record === NO_RECORD ? t("The project is gone") : record.name} />
      </dd>
      <dt>{t("Conditions")}</dt>
      <dd>
        {conditions.length === 0 ? (
          t("None. Only the steps are scored")
        ) : (
          <EmojiText
            text={conditions
              .map(c =>
                t(CONDITION_WORDS[c.kind], { value: c.kind === "within" ? numberText(c.count, lang) : c.words }),
              )
              .join(" / ")}
          />
        )}
      </dd>
    </>
  )
}

function useTried(project: string) {
  const results = useRecords(WORKFLOW_RESULT.id, { where: [{ key: "project", eq: project }] })
  return { ...useTriedIn(project), conditions: [...lastConditionsOf(results)] }
}

const Lines = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className={styles.course}>
    <b>
      <EmojiText text={title} />
    </b>
    {children}
  </div>
)

// 成り行き: 決める前と始められなかったあとはボタンを、始めたあとは様子を出す
function Course({ request, mail }: { request: TrialRequest; mail: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const { openDialog } = useActions()
  const { state } = request
  const host = useHostOf(request).name
  const time = (at: string) =>
    new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(new Date(at))
  switch (state.kind) {
    case "asked":
      return <Decide request={request} mail={mail} />
    case "not-started":
      return (
        <>
          <Lines title={t("The trial could not start")}>
            <span>{t(NOT_STARTED_WORDS[notStartedKind(state.why)])}</span>
          </Lines>
          <Decide request={request} mail={mail} again />
        </>
      )
    case "started":
      return state.sent ? (
        <>
          <Lines title={t("Sent to {host} at {time}", { host, time: time(state.at) })}>
            <span>{t("The result has not come back yet")}</span>
          </Lines>
          <div className={styles.choices}>
            <GiveUpButton request={request.id} />
          </div>
        </>
      ) : (
        <>
          <Lines title={t("Started at {time}", { time: time(state.at) })}>
            <span>{t("Keep the window open. The trial venue shows how it goes.")}</span>
          </Lines>
          <div className={styles.choices}>
            <ActionButton onClick={() => openDialog(TRIAL_VENUE_DIALOG.id)}>{t("Open the trial venue")}</ActionButton>
          </div>
        </>
      )
    case "ended":
      return <Ended outcome={state.outcome} />
    case "closed":
      return (
        <Lines title={t(state.how === "declined" ? "You declined it" : "Closed without a result")}>
          {state.reason && (
            <span>
              <EmojiText text={state.reason} />
            </span>
          )}
        </Lines>
      )
  }
}

function GiveUpButton({ request }: { request: string }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const allowed = useAllowedOn(TRIAL_REQUEST_GIVE_UP.id, {}, { record: request }).ok
  return (
    <ActionButton disabled={!allowed} onClick={() => perform(TRIAL_REQUEST_GIVE_UP.id, {}, { record: request })}>
      {t("Stop waiting")}
    </ActionButton>
  )
}

function Ended({ outcome }: { outcome: Outcome }) {
  const t = useMessages(kit)
  if (outcome.kind === "interrupted")
    return (
      <Lines title={t("Ended without a score")}>
        <span>{t(INTERRUPTION_WORDS[outcome.why])}</span>
      </Lines>
    )
  const score = outcome.kind === "model" ? scoreOf(outcome.run) : workflowScoreOf(outcome.run)
  return (
    <Lines title={t("Trial ended")}>
      <span>{t("{score} points", { score })}</span>
      {outcome.kind === "model" && <span>{t(VERDICT_WORDS[verdictOf(outcome.run)])}</span>}
    </Lines>
  )
}

// 決める所: 掛かる物の説明と、断る理由の入力と、［断る］［開始する］（もう一度なら［もう一度］）
function Decide({ request, mail, again = false }: { request: TrialRequest; mail: string; again?: boolean }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const refusalText = useRefusalText()
  const [problem, setProblem] = useState("")
  const [reason, setReason, settleReason] = useUnfinishedText(
    kit,
    { on: { record: { kind: "@matomezu/base:mail", id: mail } }, form: "decline-reason" },
    "",
  )
  const canSend = useCanSend()
  const launch = useLaunch(request)
  // 始めるのも断るのも利用者だけなので、断れるかで両方を決める
  const allowed = useAllowedOn(TRIAL_REQUEST_DECLINE.id, {}, { record: request.id }).ok
  const settle = (done: ReturnType<NonNullable<typeof launch.start>>) => {
    if (done.ok) return settleReason()
    const refused = refusalText(done)
    setProblem(typeof refused === "string" ? refused : t("The trial could not start"))
  }
  const written = reason.trim()
  const host = useHostOf(request).name
  const own = "workroom" in request.target && request.target.workroom === request.workroom
  return (
    <>
      <ul className={styles.notes}>
        <li>{t("It takes about 1 to 3 minutes, and uses the usage limit of this AI")}</li>
        <li>
          <EmojiText
            text={
              host === ""
                ? t("This screen answers questions and gives the OK in your place")
                : t("The screen of {host} answers questions and gives the OK in your place", { host })
            }
          />
        </li>
        {!own && <li>{t("When it ends, the conversation of this AI is cleared")}</li>}
        <li>
          <EmojiText
            text={host === "" ? t("Keep this window open") : t("Keep a matomezu screen open on {host}", { host })}
          />
        </li>
      </ul>
      {problem !== "" && <Problem>{problem}</Problem>}
      {launch.notice !== "" && (
        <p className={styles.missing}>
          <EmojiText text={launch.notice} />
        </p>
      )}
      <TextField
        className={controlClass}
        aria-label={t("Reason to decline")}
        placeholder={t("Reason to decline")}
        maxLength={REASON_MAX}
        disabled={!allowed}
        value={reason}
        onChange={e => setReason(e.target.value)}
      />
      <div className={styles.choices}>
        <ActionButton
          disabled={!canSend || !allowed}
          onClick={() =>
            settle(perform(TRIAL_REQUEST_DECLINE.id, written ? { reason: written } : {}, { record: request.id }))
          }
        >
          {t("Decline")}
        </ActionButton>
        <ActionButton
          primary
          disabled={!canSend || !allowed || !launch.start}
          onClick={() => launch.start && settle(launch.start())}
        >
          {t(again ? "Try again" : "Start")}
        </ActionButton>
      </div>
    </>
  )
}

// 頼み request を始める手と、始める前に出す事（足りない物があれば、始める手は無い）
function useLaunch(request: TrialRequest): {
  notice: string
  start?: () => Parameters<ReturnType<typeof useRefusalText>>[0] | { ok: true }
} {
  const t = useMessages(kit)
  const { perform } = useActions()
  const begin = useStartTrial()
  const { target, project } = request
  const tried = useTried(project ?? "")
  const gone = useRecord(PROJECT, project ?? "") === NO_RECORD
  const candidates = candidatesOf(useWorkroomRows())
  const [record] = useRecords(PAIRED_HOST, { where: [{ key: "hostId", eq: "host" in target ? target.hostId : "" }] })
  const { paired, name: host } = useHostOf(request)
  const here = useEnabledPlugins()
  const workflow = project === undefined ? undefined : { project, ...tried }
  if (workflow && gone) return { notice: t("The project is gone") }
  if (workflow && workflow.scenes.length + workflow.conditions.length === 0)
    return { notice: t("Every step to try is off. Add a condition, or turn a step on.") }
  if ("host" in target) {
    if (!record) return { notice: t("{host} is not paired with this host", { host }) }
    if (paired?.acceptsPluginMessages === false) return { notice: t(NOT_STARTED_WORDS["not-allowed"]) }
    const versionIn = (plugins: ReturnType<typeof useEnabledPlugins>) =>
      plugins.find(p => p.id === "@matomezu/model-trial")?.version
    const known = paired && paired.enabledPlugins !== PEER_UNKNOWN ? paired.enabledPlugins : undefined
    if (known && versionIn(known) === undefined)
      return { notice: t("The matomezu of {host} has no trial venue", { host }) }
    // 版が違っても、運ぶ物の形が同じなら始められるので、止めずに知らせる
    const own = versionIn(here)
    const differs = known !== undefined && own !== undefined && versionIn(known) !== own
    const args = workflow ? { workflow: { project: workflow.project, conditions: workflow.conditions } } : {}
    return {
      notice: differs ? t("The matomezu of {host} is of another version, so the trial may not start", { host }) : "",
      start: () => perform(TRIAL_REQUEST_SEND.id, args, { record: request.id }),
    }
  }
  const chosen = candidates.find(c => c.room.id === target.workroom)
  if (!chosen) return { notice: t(NOT_STARTED_WORDS["no-ai"]) }
  const readiness = readinessOf(chosen)
  if (readiness !== "ready") return { notice: t(NOT_STARTED_WORDS[readiness]) }
  const origin = { kind: "request" as const, id: request.id }
  return { notice: "", start: () => begin(chosen, { ...(workflow ? { workflow } : {}), origin }) }
}
