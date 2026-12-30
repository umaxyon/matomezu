// 設定の受け渡し。ファイル名は確認中だけ表示し、保存するのはファイルから取り込んだ事だけ。
import { useRef, useState } from "react"
import { enumValuesOf, NO_RECORD } from "../../plugin-api"
import {
  type DialogProps,
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useMessages,
  useRecord,
  useT,
} from "../../plugin-api/ui"
import { refusalMessage } from "../base"
import { ActionButton, Dialog, Problem, useAddressees, useCanSend, useDownloadText } from "../base/ui"
import { comparisonRows } from "./comparison"
import { kit } from "./kit"
import { SEND } from "./mail"
import type { TransferArgs } from "./screen"
import { COMMON, PROJECT, type Settings } from "./settings"
import styles from "./TransferDialog.module.css"
import { ATTACHMENT, type Candidate, combined, DISTRIBUTED, exported, IMPORT, inspect, snapshot } from "./transfer"
import { useWorkflow } from "./use-workflow"

type Selection = {
  file: ReturnType<typeof DISTRIBUTED.value.parse>
  data: Candidate
  name: string
  source: NonNullable<Settings["source"]>
  mail?: string
  before: Settings
}

export function TransferDialog({ args: { project, mode, mail, sender }, onClose }: DialogProps<TransferArgs>) {
  const t = useMessages(kit)
  const local = useWorkflow(project)
  const shared = useWorkflow(COMMON)
  const [current, setCurrent] = useState(local)
  const common = current.id === COMMON
  const attachment = useRecord(ATTACHMENT.id, mail ?? "")
  const destination = useRecord(PROJECT, project)
  const [postal, setPostal] = useState(false)
  const [choice, setChoice] = useState<Selection | undefined>(() => {
    if (!mail || !sender || attachment === NO_RECORD) return
    const data = inspect(attachment.file)
    if (data)
      return {
        file: attachment.file,
        data,
        name: t("Mail") + " · " + sender,
        source: { sender },
        mail,
        before: data.common ? shared : local,
      }
  })
  const [matching, setMatching] = useState(false)
  const [keep, setKeep] = useState(true)
  const [compared, setCompared] = useState(false)
  const [problem, setProblem] = useState("")
  const [loading, setLoading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const download = useDownloadText()
  const values = enumValuesOf(useCoreCatalog(), DISTRIBUTED.id)
  const scope = (all: boolean) => t(all ? "Common" : "Local")
  function choose(raw: unknown, name: string, source: Selection["source"]) {
    const file = DISTRIBUTED.value.safeParse(raw).data
    const data = inspect(file)
    if (!file || !data) {
      setProblem(t("Invalid"))
      return
    }
    setProblem("")
    setChoice({ file, data, name, source, ...(mail ? { mail } : {}), before: data.common ? shared : local })
    setMatching(false)
    setCompared(false)
    setKeep(true)
  }
  async function read(file: File) {
    setLoading(true)
    try {
      choose(JSON.parse(await file.text()), file.name, "file")
    } catch {
      setProblem(t("Invalid"))
    } finally {
      setLoading(false)
    }
  }
  const cancel = <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
  const stop = <ActionButton onClick={onClose}>{t("Stop")}</ActionButton>
  const liveExport = common ? shared : local
  const title =
    mode === "export"
      ? "Export workflow"
      : choice && (!choice.data.different || matching) && choice.before.git !== choice.data.settings.git && !compared
        ? "Git differs"
        : "Import workflow"
  function content() {
    if (mode === "export" && snapshot(liveExport) !== snapshot(current))
      return (
        <>
          <Problem>{t("Recheck")}</Problem>
          <footer>
            {cancel}
            <ActionButton onClick={() => setCurrent(liveExport)}>{t("Reload")}</ActionButton>
          </footer>
        </>
      )
    if (mode === "export")
      return (
        <>
          <div className={styles.line}>
            {[false, true].map(all => (
              <label key={String(all)}>
                <input
                  type="radio"
                  name="scope"
                  checked={all === common}
                  onChange={() => setCurrent(all ? shared : local)}
                />
                {scope(all)}
              </label>
            ))}
          </div>
          <div className={styles.notice}>{t("Check text")}</div>
          <b>{t("Contents")}</b>
          <div className={styles.scroll}>
            <Rows after={current} />
          </div>
          <div className={styles.line}>
            {[false, true].map(byMail => (
              <label key={String(byMail)}>
                <input name="method" type="radio" checked={postal === byMail} onChange={() => setPostal(byMail)} />
                {t(byMail ? "Mail" : "File")}
              </label>
            ))}
          </div>
          {postal ? (
            <SendSettings current={current} close={onClose} />
          ) : (
            <footer>
              {cancel}
              <ActionButton
                primary
                onClick={() => {
                  download("workflow.json", JSON.stringify(exported(current), null, 2))
                  onClose()
                }}
              >
                {t("Export")}
              </ActionButton>
            </footer>
          )}
        </>
      )
    if (mail && (!choice || attachment === NO_RECORD))
      return (
        <>
          <Problem>{t("Invalid")}</Problem>
          <footer>{cancel}</footer>
        </>
      )
    if (!choice)
      return (
        <>
          <div>{t("Source")}</div>
          <div className={styles.option}>
            <div>
              <b>{t("File")}</b>
              <div>{t("Open file")}</div>
            </div>
            <ActionButton disabled={loading} onClick={() => input.current?.click()}>
              {t("Choose file")}
            </ActionButton>
            <input
              hidden
              ref={input}
              type="file"
              accept=".json,application/json"
              onChange={e => {
                const file = e.target.files?.[0]
                e.target.value = ""
                if (file) void read(file)
              }}
            />
          </div>
          {values.length > 0 && (
            <>
              <b>{t("Plugins")}</b>
              <div className={styles.scroll}>
                {values.map(v => (
                  <div className={styles.option} key={v.id}>
                    <div>
                      {t(v.title)} · {scope(DISTRIBUTED.value.safeParse(v.data).data?.scope === "common")}
                      <div>{v.id}</div>
                    </div>
                    <ActionButton disabled={loading} onClick={() => choose(v.data, v.id, v.id)}>
                      {t("Choose")}
                    </ActionButton>
                  </div>
                ))}
              </div>
            </>
          )}
          {problem && <Problem>{problem}</Problem>}
          <small>{t("Before import")}</small>
          <footer>{cancel}</footer>
        </>
      )
    const { data, before, name } = choice
    const live = data.common ? shared : local
    if (snapshot(before) !== snapshot(live))
      return (
        <>
          <Problem>{t("Stale")}</Problem>
          <footer>
            {cancel}
            <ActionButton onClick={() => choose(choice.file, name, choice.source)}>{t("Compare")}</ActionButton>
          </footer>
        </>
      )
    if (data.different && !matching)
      return (
        <>
          <div className={styles.notice}>{t("Versions")}</div>
          <div className={styles.scroll}>
            <b>{t("Matches")}</b>
            <p>{data.matching.map(s => t(s)).join(" · ")}</p>
            {data.missing.length > 0 && (
              <>
                <b>{t("Keep")}</b>
                <p>{data.missing.map(s => t(s)).join(" · ")}</p>
              </>
            )}
            {data.extra.length > 0 && (
              <>
                <b>{t("Skip")}</b>
                <p>{data.extra.join(" · ")}</p>
              </>
            )}
          </div>
          <footer>
            {stop}
            <ActionButton primary onClick={() => setMatching(true)}>
              {t("Compare matching")}
            </ActionButton>
          </footer>
        </>
      )
    const differs = before.git !== data.settings.git
    if (differs && !compared)
      return (
        <>
          <div>
            {t("Current")} · {t(before.git ?? "Not set")}
          </div>
          <div>
            {t("Incoming")} · {t(data.settings.git ?? "Not set")}
          </div>
          {[true, false].map(k => (
            <label className={styles.option} key={String(k)}>
              <span>
                <input type="radio" name="git" checked={keep === k} onChange={() => setKeep(k)} />
                <b>{t(k ? "Keep Git" : "Use Git")}</b>
                <span className={styles.detail}>{t(k ? "Keep steps" : "Include Git")}</span>
              </span>
            </label>
          ))}
          <footer>
            {stop}
            <ActionButton primary onClick={() => setCompared(true)}>
              {t("Compare")}
            </ActionButton>
          </footer>
        </>
      )
    return <Comparison choice={choice} project={project} keepGit={differs && keep} close={onClose} />
  }
  return (
    <Dialog title={t(title)} width={680} onClose={onClose}>
      <div className={styles.body}>
        {choice && (
          <div>
            <bdi>{choice.name}</bdi> ·{" "}
            {mail && !choice.data.common && destination !== NO_RECORD ? (
              <bdi>{destination.name}</bdi>
            ) : (
              scope(choice.data.common)
            )}
          </div>
        )}
        {content()}
      </div>
    </Dialog>
  )
}

function Comparison({
  choice,
  project,
  keepGit,
  close,
}: {
  choice: Selection
  project: string
  keepGit: boolean
  close: () => void
}) {
  const { data, file, before, source } = choice
  const t = useMessages(kit)
  const actions = useActions()
  const [saving, setSaving] = useState(false)
  const catalog = useCoreCatalog()
  const [failed, setFailed] = useState<string | null>(null) // 断られた理由（訳した文）
  const args = {
    project,
    ...(choice.mail ? { mail: choice.mail } : { file }),
    source,
    expected: snapshot(before),
    keepGit,
  }
  const allowed = useAllowedOn(IMPORT.id, args).ok
  const after = combined(before, data, keepGit)
  async function apply() {
    setSaving(true)
    const result = await actions.performConfirmed(IMPORT.id, args)
    if (result.ok) close()
    else {
      setFailed(t(refusalMessage(catalog, result, kit.message("Failed"))))
      setSaving(false)
    }
  }
  return (
    <>
      <div className={styles.notice}>{t("Warning")}</div>
      <div className={styles.scroll}>
        <b>{t("Differences")}</b>
        <Rows before={before} after={after} changes />
        <details>
          <summary>{t("All steps")}</summary>
          <Rows before={before} after={after} />
        </details>
      </div>
      {failed && <Problem>{failed}</Problem>}
      <footer>
        <ActionButton disabled={saving} onClick={close}>
          {t("Cancel")}
        </ActionButton>
        <ActionButton primary disabled={!allowed || saving} onClick={apply}>
          {t(data.different ? "Import matching" : "Import")}
        </ActionButton>
      </footer>
    </>
  )
}

function Rows({ before, after, changes }: { before?: Settings; after: Settings; changes?: boolean }) {
  const t = useMessages(kit)
  const { left, right, keys } = comparisonRows(t, after, before, changes)
  if (!keys.length) return <p>{t("No changes")}</p>
  return (
    <div className={styles.rows} data-compare={!!before}>
      {before && (
        <>
          <strong>{t("Current")}</strong>
          <strong>{t("After import")}</strong>
        </>
      )}
      {keys.flatMap(k =>
        (before ? [left, right] : [right]).map(side => (
          <div key={JSON.stringify([side === left, k])}>
            <small>{(side.get(k) ?? left.get(k) ?? right.get(k))?.label}</small>
            <div dir="auto">{side.get(k)?.value ?? "—"}</div>
          </div>
        )),
      )}
    </div>
  )
}

function SendSettings({ current, close }: { current: Settings; close: () => void }) {
  const t = useMessages(kit)
  const text = useT()
  const peers = useAddressees()
  const actions = useActions()
  const [selected, setSelected] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const catalog = useCoreCatalog()
  const [failed, setFailed] = useState<string | null>(null) // 断られた理由（訳した文）
  const hosts = peers.filter(p => p.sendable && selected.includes(p.hostId)).map(p => p.hostId)
  const args = { id: current.id, expected: snapshot(current), hosts }
  const allowed = useAllowedOn(SEND.id, args).ok
  const canSend = useCanSend()
  async function send() {
    setSending(true)
    const result = await actions.performConfirmed(SEND.id, args)
    if (result.ok) close()
    else {
      setFailed(t(refusalMessage(catalog, result, kit.message("Delivery failed"))))
      setSending(false)
    }
  }
  return (
    <>
      <b>{t("Recipients")}</b>
      <div className={styles.recipients}>
        {!peers.length && t("No peers")}
        {peers.map(p => (
          <label key={p.hostId}>
            <input
              type="checkbox"
              disabled={sending || !p.sendable}
              checked={hosts.includes(p.hostId)}
              onChange={e => setSelected(e.target.checked ? [...hosts, p.hostId] : hosts.filter(h => h !== p.hostId))}
            />
            <bdi>{p.label}</bdi> {!p.sendable && text(p.unsendable)}
          </label>
        ))}
      </div>
      {failed && <Problem>{failed}</Problem>}
      <footer>
        <ActionButton disabled={sending} onClick={close}>
          {t("Cancel")}
        </ActionButton>
        <ActionButton primary disabled={!canSend || !allowed || !hosts.length || sending} onClick={send}>
          {t("Send")}
        </ActionButton>
      </footer>
    </>
  )
}
