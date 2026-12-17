// ワークフローの図と、選んだ場面の編集。変更は保存までプレビューにとどめる。
import { Fragment, useState } from "react"
import { NO_RECORD } from "../../plugin-api"
import {
  useActions,
  useCoreCatalog,
  useMessages,
  useRecord,
  useScreen,
  useScreens,
  useSettings,
} from "../../plugin-api/ui"
import { NO_MODEL, NO_OCCUPANT, refusalMessage } from "../base"
import {
  ActionButton,
  BarButton,
  controlClass,
  IconButton,
  Problem,
  Switch,
  TextArea,
  useWorkroomRows,
} from "../base/ui"
import { kit } from "./kit"
import { MODELS } from "./models"
import { programOf } from "./program"
import { initial, promptText } from "./prompts"
import { GIT_DIALOG, SCREEN } from "./screen"
import {
  COMMON,
  COMMON_SCENES,
  changed,
  empty,
  enabled,
  type Git,
  type Guard,
  guarded,
  guardsOf,
  isCommon,
  LIMIT,
  PROJECT,
  PROJECT_SCENES,
  promptsFor,
  SAVE,
  type Scene,
  sameTarget,
  selected,
  type Target,
  TIMES,
  WORKFLOW,
} from "./settings"
import styles from "./Workflow.module.css"

export function WorkflowButton({ project }: { project: string }) {
  const { open } = useScreens()
  const t = useMessages(kit)
  return <BarButton onClick={() => open(SCREEN, { project })}>{t("Workflow")}</BarButton>
}
function useWorkflow(id: string) {
  const record = useRecord(WORKFLOW.id, id)
  return record === NO_RECORD ? empty(id) : record
}
function useModels() {
  const stored = useRecord(MODELS.id, "models")
  const models: Target[] = stored === NO_RECORD ? [] : [...stored.models]
  const rows = useWorkroomRows()
  for (const { participant, model } of rows) {
    if (participant === NO_OCCUPANT || model === NO_MODEL) continue
    const target = { program: programOf(participant.ai), model }
    if (!models.some(m => sameTarget(m, target))) models.push(target)
  }
  return models
}
const GUARD_HELP = {
  reportChecks: "reportChecks help",
  stopUnaskedClose: "stopUnaskedClose help",
  mergeNudge: "mergeNudge help",
  goOnNudge: "goOnNudge help",
  showByMail: "showByMail help",
} as const satisfies Record<Guard, string>
const programs: Target[] = [{ program: "Claude" }, { program: "Codex" }]
const targetKey = (target?: Target) => JSON.stringify([target?.program, target?.model])
const label = (target: Target) => (target.model ? `${target.model} · ${target.program}` : target.program)

export function Workflow() {
  const { project } = useScreen(SCREEN).props
  return <ProjectWorkflow key={project} project={project} />
}
function ProjectWorkflow({ project }: { project: string }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const info = useRecord(PROJECT, project)
  const { close } = useScreens()
  const actions = useActions()
  const catalog = useCoreCatalog()
  const local = useWorkflow(project)
  const shared = useWorkflow(COMMON)
  const models = useModels()
  const [scene, setScene] = useState<Scene>("receive")
  const [target, setTarget] = useState<Target>()
  const [draft, setDraft] = useState<{
    git?: Git
    text?: string | null
    on?: boolean
    review?: (typeof TIMES)[number]
  }>({})
  const [problem, setProblem] = useState("")
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState<{ go: () => void }>()
  const settings = isCommon(scene) ? shared : local
  // 別の窓から選択が変わっても、編集を始めたときの Git の文として扱う。
  const git = scene === "deliver" ? ("git" in draft ? draft.git : local.git) : undefined
  const stale = scene === "deliver" && git !== local.git
  const current = stale ? { ...settings, git } : settings
  const prompts = promptsFor(current, scene)
  const own = prompts.find(p => sameTarget(p.target, target))
  const value = draft.text === undefined ? own?.text : draft.text
  const inherited = selected(
    prompts.filter(p => p !== own),
    target,
  )
  const editing = !target || value != null
  const original = initial({ ...current, review: draft.review ?? current.review }, scene)
  const text = value ?? inherited?.text ?? original
  const change = {
    kind: "scene" as const,
    scene,
    git,
    target,
    text: !target && value === original ? null : (value ?? null),
    on: draft.on ?? enabled(settings, scene),
    review: draft.review ?? settings.review ?? ("before" as const),
  }
  const preview = changed(settings, change) ?? settings
  const view = isCommon(scene) ? local : preview
  const review = view.review ?? "before"
  const dirty = Object.keys(draft).length > 0
  // 続きの催促を止めている間は、催促に添える「途中で止まった」の文は渡らない
  const unused = scene === "stall" && !guarded(local, "goOnNudge")
  const [guarding, setGuarding] = useState(false)
  // 守りの入り切りは、文の下書きと別に、押したときに保存する
  async function switchGuard(guard: Guard, on: boolean) {
    setGuarding(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change: { kind: "guard", guard, on } })
    setGuarding(false)
    if (!result.ok) setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
  }
  const tabs: Target[] = [...programs]
  for (const item of [...prompts.map(p => p.target), target]) {
    if (item && !tabs.some(m => sameTarget(item, m))) tabs.push(item)
  }
  const available = models.filter(m => !tabs.some(tab => sameTarget(tab, m)))
  const total = PROJECT_SCENES.reduce(
    (sum, s) => sum + (s !== "stall" && enabled(view, s) ? promptText(view, s, target).length : 0),
    0,
  )
  const reset = () => {
    setDraft({})
    setPending(undefined)
    setProblem("")
    setAdding(false)
  }
  function leave(go: () => void) {
    if (saving) return
    if (dirty) setPending({ go })
    else {
      reset()
      go()
    }
  }
  async function save() {
    setSaving(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change })
    setSaving(false)
    if (!result.ok) {
      setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
      return
    }
    if (!value && target?.model) setTarget(undefined)
    reset()
  }
  function node(s: Scene) {
    const record = s === scene ? preview : isCommon(s) ? shared : local
    return (
      <button
        type="button"
        className={styles.node}
        aria-pressed={s === scene}
        data-off={!enabled(record, s)}
        onClick={() => {
          if (s !== scene)
            leave(() => {
              setScene(s)
              setTarget(undefined)
            })
        }}
      >
        {t(s)}
      </button>
    )
  }
  const flow: Scene[] = ["receive", "ask", "answer", "build"]
  if (review !== "after") flow.push("review")
  flow.push("deliver")
  if (review === "both" || review === "after") flow.push("review")
  const number = new Intl.NumberFormat(lang)
  return (
    <div className={styles.screen}>
      <header className={styles.row}>
        <b>{t("Workflow")}</b>
        <details className={styles.help}>
          <summary aria-label={t("Help")}>?</summary>
          <p>{t("Help")}</p>
        </details>
        {info !== NO_RECORD && <span>{info.name}</span>}
        <span className={styles.space} />
        <IconButton label={t("Close")} onClick={() => leave(close)}>
          ×
        </IconButton>
      </header>
      <div className={styles.scroll}>
        <div className={styles.content}>
          <div className={styles.row}>
            <b>{t("Git")}</b>
            <span className={styles.space}>{t(local.git ?? "Not set")}</span>
            <ActionButton onClick={() => leave(() => actions.openDialog(GIT_DIALOG.id, { project }))}>
              {t("Change")}
            </ActionButton>
          </div>
          <section className={styles.flow}>
            {flow.map((s, i) => (
              <Fragment key={s + (s === "review" && i > 4 ? "After" : "")}>
                {i > 0 && <span aria-hidden="true">→</span>}
                {node(s)}
              </Fragment>
            ))}
          </section>
          <div className={styles.row}>
            {node("stall")}
            {node("refresh")}
          </div>
          <section className={styles.shared}>
            <b>{t("Common")}</b>
            <div className={styles.row}>
              {COMMON_SCENES.map(s => (
                <Fragment key={s}>{node(s)}</Fragment>
              ))}
            </div>
          </section>
          <section className={styles.panel}>
            <div className={unused ? `${styles.row} ${styles.unused}` : styles.row}>
              <b>{t(scene)}</b>
              {scene === "review" ? (
                TIMES.map(time => (
                  <label key={time}>
                    <input
                      type="radio"
                      disabled={saving}
                      name="review"
                      checked={review === time}
                      onChange={() => setDraft({ ...draft, git, review: time })}
                    />
                    {t(time)}
                  </label>
                ))
              ) : (
                <label>
                  <input
                    type="checkbox"
                    disabled={saving}
                    checked={change.on}
                    onChange={e => setDraft({ ...draft, git, on: e.target.checked })}
                  />
                  {t(change.on ? "On" : "Off")}
                </label>
              )}
              {scene === "deliver" && <small>{t(git ?? "Not set")}</small>}
            </div>
            <div className={styles.tabs}>
              {[undefined, ...tabs].map(tab => (
                <button
                  key={targetKey(tab)}
                  type="button"
                  aria-pressed={sameTarget(tab, target)}
                  onClick={() => {
                    if (!sameTarget(tab, target)) leave(() => setTarget(tab))
                  }}
                >
                  {tab ? label(tab) : t("Default")}
                </button>
              ))}
              <button type="button" aria-label={t("Add")} aria-expanded={adding} onClick={() => setAdding(!adding)}>
                ＋
              </button>
            </div>
            {adding && (
              <div className={styles.row}>
                {available.length === 0
                  ? t("Empty")
                  : available.map(m => (
                      <ActionButton key={targetKey(m)} onClick={() => leave(() => setTarget(m))}>
                        {label(m)}
                      </ActionButton>
                    ))}
              </div>
            )}
            {!editing && (
              <div className={styles.row}>
                <span>{t("Using text from {name}", { name: inherited?.target?.program ?? t("Default") })}</span>
                <ActionButton disabled={saving} onClick={() => setDraft({ ...draft, git, text })}>
                  {t("Write")}
                </ActionButton>
              </div>
            )}
            <TextArea
              className={unused ? `${controlClass} ${styles.unused}` : controlClass}
              aria-label={t(scene)}
              rows={6}
              maxLength={LIMIT}
              readOnly={!editing || saving}
              value={text}
              onChange={e => setDraft({ ...draft, git, text: e.target.value })}
            />
            <small>
              {t("{left} characters left · {total} on assignment", {
                left: number.format(LIMIT - text.length),
                total: number.format(total),
              })}
            </small>
            {guardsOf(scene).length > 0 && (
              <section className={styles.guards}>
                <b>{t("Guards")}</b>
                {guardsOf(scene).map(guard => (
                  <div key={guard} className={styles.row}>
                    <Switch
                      label={t(guard)}
                      checked={guarded(settings, guard)}
                      disabled={guarding || (scene === "review" && (local.review ?? "before") === "never")}
                      onChange={on => void switchGuard(guard, on)}
                    />
                    <span>{t(guard)}</span>
                    <details className={styles.help}>
                      <summary aria-label={t("Help")}>?</summary>
                      <p>{t(GUARD_HELP[guard])}</p>
                    </details>
                  </div>
                ))}
              </section>
            )}
            {stale && <Problem>{t("Changed")}</Problem>}
            {problem && <Problem>{problem}</Problem>}
            {pending ? (
              <div className={styles.row}>
                <b>{t("Discard")}</b>
                <ActionButton onClick={() => setPending(undefined)}>{t("Cancel")}</ActionButton>
                <ActionButton
                  primary
                  onClick={() => {
                    reset()
                    pending.go()
                  }}
                >
                  {t("Apply")}
                </ActionButton>
              </div>
            ) : (
              <div className={styles.row}>
                {editing && (
                  <ActionButton
                    disabled={value == null || saving}
                    onClick={() => setDraft({ ...draft, git, text: null })}
                  >
                    {t(target ? "Inherit" : "Reset")}
                  </ActionButton>
                )}
                <span className={styles.space} />
                <ActionButton disabled={!dirty || saving} onClick={reset}>
                  {t("Cancel")}
                </ActionButton>
                <ActionButton
                  primary
                  disabled={!dirty || saving || stale || (value != null && !value.trim())}
                  onClick={() => void save()}
                >
                  {t("Save")}
                </ActionButton>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
