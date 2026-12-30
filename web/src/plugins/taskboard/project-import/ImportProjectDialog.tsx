// プロジェクトのインポートのダイアログ: 選んだプロジェクトアーカイブ file を常駐に下見してもらい、入っている物を出す。
// 無いプロジェクトなら［インポート］。プレフィクスがほかのプロジェクトとぶつかれば、その場で書き換えるまで押せない（重なりは画面の今のプロジェクトで見る）。
// 同じプロジェクトが在れば、入れ替えると何が消えるかと、［バックアップを取る］・バックアップの設定を開く口を出し、［入れ替える］（危ない色）。
// この matomezu が受け付けない画像があれば、抜いて入れる枚数と、画像のある所を並べる。
// 入っていないプラグインの物・この matomezu の形に合わない物・プロジェクトの外の同じ物があるか、ファイルが読めなければ、訳を出して押せない。
// 確かめている間と入れている間は、している事と進み具合の棒を出す。［やめる］は、確かめている間なら何も変えずに終わり、書き込んでいる間だけ押せない。
// 入れたら閉じる（入れる前に常駐がもう一度確かめ、断られたら訳を出す）
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { NO_RECORD, parsedRecord } from "../../../plugin-api"
import { useMessages, useRecords } from "../../../plugin-api/ui"
import {
  ActionButton,
  type ArchivePreview,
  type ArchivePreviewAnswer,
  type ArchiveProgress,
  type ImportArchiveAnswer,
  ModalForm,
  Note,
  Problem,
  unfixable,
  useImportArchive,
  useOpenSettings,
  usePreviewArchive,
  useTakeBackup,
} from "../../base/ui"
import { ArchiveProgressBar } from "../archive-progress/ArchiveProgressBar"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PrefixFields, prefixState } from "../project-settings/PrefixFields"
import { STORY } from "../story"
import { TICKET } from "../ticket"
import { HISTORY } from "../ticket-history"
import styles from "./ImportProjectDialog.module.css"
import type { PROJECT_IMPORT_MESSAGES } from "./messages"

type Message = keyof typeof PROJECT_IMPORT_MESSAGES
type Translate = (key: Message, params?: Readonly<Record<string, string>>) => string

// 形に合わない物の種類の名前（タスクボードの種類のほかは id のまま）
const KIND_NAMES: Readonly<Record<string, Message>> = {
  page: "kind:page",
  book: "kind:book",
  counter: "kind:counter",
  scope: "kind:scope",
  root: "kind:root",
  [PROJECT.id]: "kind:root",
  [TICKET.id]: "kind:ticket",
  [STORY.id]: "kind:story",
  [HISTORY.id]: "kind:history",
}

// 受けなかった訳の文言
const REASONS: Readonly<Record<string, Message>> = {
  "not-archive": "This is not a project archive",
  newer: "A newer matomezu exported this file. Update matomezu.",
  "being-edited": "Someone is changing this project in another window. Try again when it is done.",
}

export function ImportProjectDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const t = useMessages(kit)
  const preview = usePreviewArchive()
  const importArchive = useImportArchive()
  const [answer, setAnswer] = useState<ArchivePreviewAnswer | "reading" | "failed">("reading")
  const [prefix, setPrefix] = useState("")
  const [storyPrefix, setStoryPrefix] = useState("")
  const [progress, setProgress] = useState<ArchiveProgress>({ step: "reading", percent: 0 })
  // 入れている間の、やめる合図（入れていなければ null）
  const importing = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState<"importing" | "stopping" | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  // 下見を頼む（閉じたら signal でやめる）
  const look = useCallback(
    async (edits: Readonly<Record<string, string>>, signal: AbortSignal) => {
      setProgress({ step: "reading", percent: 0 })
      setAnswer("reading")
      const got = await preview(file, edits, { told: setProgress, signal }).catch(() => "failed" as const)
      if (!signal.aborted) setAnswer(got)
      return got
    },
    [file, preview],
  )
  const open = useRef(new AbortController())
  useEffect(() => {
    const closing = new AbortController()
    open.current = closing
    void look({}, closing.signal).then(got => {
      if (closing.signal.aborted || got === "failed" || !got.ok) return
      const project = parsedRecord(PROJECT, got.preview.record)
      if (project === NO_RECORD) return
      setPrefix(project.prefix)
      setStoryPrefix(project.storyPrefix)
    })
    return () => closing.abort()
  }, [look])
  const read = typeof answer === "object" && answer.ok ? answer.preview : undefined
  const project = read ? parsedRecord(PROJECT, read.record) : NO_RECORD
  const others = useRecords(PROJECT.id, { where: [] }).filter(p => p.id !== read?.root.id)
  const prefixes = prefixState(prefix, storyPrefix, others)
  // 下見で出た断りのうち、プレフィクスのぶつかりはその場で直せる（ほかは直せない。ほかの窓で直しているなら、直し終えてからやり直す）
  const blocked = read !== undefined && (unfixable(read) || read.beingEdited === true)
  const ready = read !== undefined && project !== NO_RECORD && !blocked && prefixes.ready && busy === null
  const run = async () => {
    if (!read || project === NO_RECORD) return
    const cancel = new AbortController()
    importing.current = cancel
    setProgress({ step: "checking", percent: 0 })
    setBusy("importing")
    setRefused(null)
    const edits = { prefix: prefix.trim(), storyPrefix: storyPrefix.trim() }
    const done: ImportArchiveAnswer | "failed" = await importArchive(file, edits, read.replaces, {
      told: setProgress,
      signal: cancel.signal,
    }).catch(() => "failed" as const)
    importing.current = null
    if (done !== "failed" && (done.ok || done.reason === "cancelled")) return onClose()
    setBusy(null)
    setRefused(t((done !== "failed" && REASONS[done.reason]) || "Could not import the project"))
    // 下見のあとで今の物が変わって入れられなくなったら、下見し直して訳を出す
    if (done !== "failed" && (done.reason === "not-importable" || done.reason === "being-edited"))
      await look(edits, open.current.signal)
  }
  // 入れている間にやめたら、常駐が止まったか入れ終えたかの答えを待ってから閉じる
  const stop = () => {
    if (!importing.current) return onClose()
    setBusy("stopping")
    importing.current.abort()
  }
  return (
    <ModalForm
      title={t("Import a project")}
      ok={read?.replaces ? t("Replace") : t("Import")}
      danger={read?.replaces}
      cancel={t("Cancel import")}
      cancelReady={busy === null || (busy === "importing" && progress.step !== "writing")}
      ready={ready}
      onOk={run}
      onCancel={stop}
      width={520}
    >
      <div className={styles.rows}>
        <Row label={t("File")}>{file.name}</Row>
        {(answer === "reading" || busy !== null) && <ArchiveProgressBar progress={progress} />}
        {answer === "failed" && <Problem>{t("Could not read the file")}</Problem>}
        {typeof answer === "object" && !answer.ok && (
          <Problem>{t(REASONS[answer.reason] ?? "Could not read the file")}</Problem>
        )}
        {read && project !== NO_RECORD && !blocked && busy === null && (
          <>
            {!read.replaces && <Row label={t("Project name")}>{project.name}</Row>}
            {(!read.replaces || read.conflicts.length > 0) && (
              <PrefixFields
                prefix={prefix}
                storyPrefix={storyPrefix}
                others={others}
                onPrefix={setPrefix}
                onStoryPrefix={setStoryPrefix}
              />
            )}
            <Row label={t("In it")}>{contents(t, read)}</Row>
            {read.leftOutImages && <LeftOutImagesView {...read.leftOutImages} />}
            {read.replaces ? (
              <Replacing name={project.name} />
            ) : (
              <Note>{t("Assignees of workrooms not on this matomezu are taken off. Who made each ticket stays.")}</Note>
            )}
          </>
        )}
        {read && blocked && <Blocked preview={read} />}
        {refused && <Problem>{refused}</Problem>}
      </div>
    </ModalForm>
  )
}

// 入っている物の 1 行（入れ替えなら、チケットの今の数を添える）
function contents(t: Translate, p: ArchivePreview): string {
  const tickets = `${p.counts[TICKET.id] ?? 0}`
  return [
    p.replaces
      ? t("Tickets {count} (now {now})", { count: tickets, now: `${p.nowCounts[TICKET.id] ?? 0}` })
      : t("Tickets {count}", { count: tickets }),
    t("Stories {count}", { count: `${p.counts[STORY.id] ?? 0}` }),
    t("Books {count}", { count: `${p.books}` }),
    t("Images {count}", { count: `${p.assets}` }),
  ].join(t("list separator"))
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{children}</span>
    </div>
  )
}

// 抜いて入れる画像の、枚数の文と、画像のある所（分かる物が無ければ文だけ）
function LeftOutImagesView({ count, places }: { count: number; places: readonly string[] }) {
  const t = useMessages(kit)
  const heading = useId()
  return (
    <div>
      <p role="alert" className={styles.danger}>
        {t("This matomezu does not take {count} of its images. They are left out of the import.", {
          count: `${count}`,
        })}
      </p>
      {places.length > 0 && (
        <>
          <p id={heading} className={styles.placesHeading}>
            {t("Where the images are")}
          </p>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: キーでスクロールする */}
          <ul aria-labelledby={heading} className={styles.places} tabIndex={0}>
            {places.map(place => (
              <li key={place}>{place}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// 入れ替えるときの、消える物の文と、先にバックアップを取る口
function Replacing({ name }: { name: string }) {
  const t = useMessages(kit)
  const take = useTakeBackup()
  const openBackups = useOpenSettings("@matomezu/base:settings-backup")
  const [backup, setBackup] = useState<"none" | "taking" | "taken" | "failed">("none")
  return (
    <>
      <p role="alert" className={styles.danger}>
        {t(
          "“{name}” is here already. Its contents are removed and replaced with this file's. Tickets not in the file and their worker books are gone.",
          { name },
        )}
      </p>
      <div className={styles.backup}>
        <ActionButton
          disabled={backup === "taking"}
          onClick={() => {
            setBackup("taking")
            take().then(
              () => setBackup("taken"),
              () => setBackup("failed"),
            )
          }}
        >
          {t("Take a backup")}
        </ActionButton>
        <button type="button" className={styles.link} onClick={openBackups}>
          {t("Backup settings")}
        </button>
        {backup === "taken" && <span className={styles.done}>{t("Backup taken")}</span>}
        {backup === "failed" && <span className={styles.failed}>{t("Could not take a backup")}</span>}
      </div>
    </>
  )
}

// 入れられない訳（入っていないプラグイン・形に合わない物・プロジェクトの外の同じ物・ほかの窓で直している）
function Blocked({ preview }: { preview: ArchivePreview }) {
  const t = useMessages(kit)
  const kinds = preview.misfits
    .map(m => `${KIND_NAMES[m.kind] ? t(KIND_NAMES[m.kind] as Message) : m.kind} ${m.count}`)
    .join(t("list separator"))
  return (
    <>
      {preview.missingPlugins.length > 0 && (
        <Problem>
          {t("It has things of plugins not installed: {plugins}", { plugins: preview.missingPlugins.join(", ") })}
        </Problem>
      )}
      {preview.misfits.length > 0 && (
        <Problem>{t("It has things that do not fit this matomezu: {kinds}", { kinds })}</Problem>
      )}
      {preview.collisions > 0 && (
        <Problem>
          {t("{count} things in it are on this matomezu already outside the project", {
            count: `${preview.collisions}`,
          })}
        </Problem>
      )}
      {preview.beingEdited && <Problem>{t(REASONS["being-edited"] as Message)}</Problem>}
    </>
  )
}
