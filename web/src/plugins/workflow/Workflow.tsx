// ワークフローの図と、選んだ場面の編集。変更は保存までプレビューにとどめる。
import { useId, useLayoutEffect, useRef, useState } from "react"
import { NO_RECORD } from "../../plugin-api"
import {
  PROBE_ARG,
  useActions,
  useAllowedOn,
  useCommand,
  useCoreCatalog,
  useHoldUnfinished,
  useMessages,
  usePluginState,
  useRecord,
  useSettings,
  useUpdatePluginState,
} from "../../plugin-api/ui"
import { NO_MODEL, NO_OCCUPANT, refusalMessage } from "../base"
import {
  ActionButton,
  BarButton,
  Confirm,
  controlClass,
  HelpButton,
  IconButton,
  LineIcon,
  Problem,
  Switch,
  TextArea,
  Tip,
  useAnchorsScroll,
  useWorkroomRows,
} from "../base/ui"
import { kit } from "./kit"
import { MODELS } from "./models"
import { programOf } from "./program"
import { initial, promptText } from "./prompts"
import { EDITS, type Edit, GIT_DIALOG, TRANSFER_DIALOG } from "./screen"
import {
  applies,
  COMMON,
  COMMON_SCENES,
  changed,
  empty,
  enabled,
  type Guard,
  guarded,
  guardsOf,
  isCommon,
  PROJECT,
  PROJECT_SCENES,
  promptLength,
  promptsFor,
  reviewTime,
  SAVE,
  type Scene,
  sameTarget,
  sceneGit,
  selected,
  type Target,
  TIMES,
  WORKFLOW,
} from "./settings"
import { exported, IMPORT } from "./transfer"
import styles from "./Workflow.module.css"

export function WorkflowButton({ project }: { project: string }) {
  const open = useCommand("@matomezu/taskboard:workflow-show")
  const t = useMessages(kit)
  return <BarButton onClick={() => open.run({ project })}>{t("Workflow")}</BarButton>
}
export function useWorkflow(id: string) {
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
  worktreeNudge: "worktreeNudge help",
  mergeNudge: "mergeNudge help",
  goOnNudge: "goOnNudge help",
  showByMail: "showByMail help",
} as const satisfies Record<Guard, string>
const position = (scene: Scene, after: boolean) => (scene === "review" && after ? "review-after" : scene)
const programs: Target[] = [{ program: "Claude" }, { program: "Codex" }]
const targetKey = (target?: Target) => JSON.stringify([target?.program, target?.model])
const label = (target: Target) => (target.model ? `${target.model} · ${target.program}` : target.program)

export function Workflow({
  project,
  registerLeave,
  onSaving,
}: {
  project: string
  registerLeave: (leave: (go: () => void) => void) => () => void
  onSaving: (saving: boolean) => void
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const actions = useActions()
  const catalog = useCoreCatalog()
  const local = useWorkflow(project)
  const canImport = useAllowedOn(IMPORT.id, {
    project,
    expected: PROBE_ARG,
    source: "file",
    file: exported(empty(project)),
    keepGit: false,
  }).ok
  const shared = useWorkflow(COMMON)
  const models = useModels()
  const edit = usePluginState(kit, EDITS)[project]
  const update = useUpdatePluginState(kit, EDITS)
  const put = (next: Edit | undefined) =>
    update(now => {
      const edits = { ...now }
      if (next) edits[project] = next
      else delete edits[project]
      return edits
    })
  const { scene, target, draft }: Edit = edit ?? { scene: "receive", draft: {} }
  const setDraft = (next: Edit["draft"]) => put({ scene, target, after: edit?.after, draft: next })
  const setTarget = (next: Target | undefined) => put({ scene, target: next, after: edit?.after, draft: {} })
  const radio = useId()
  const countId = useId()
  const list = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const listScroll = useAnchorsScroll(kit.name("steps"))
  const panelScroll = useAnchorsScroll(kit.name("editor"))
  const [problem, setProblem] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState<{ go?: (() => void) | undefined }>()
  const settings = isCommon(scene) ? shared : local
  // 別の窓から選択が変わっても、編集を始めたときの Git の文として扱う。
  const git = "git" in draft ? draft.git : sceneGit(scene, settings)
  const stale = git !== sceneGit(scene, settings) || !applies(settings, scene)
  const current = stale ? { ...settings, git } : settings
  const prompts = promptsFor(current, scene)
  const own = prompts.find(p => sameTarget(p.target, target))
  const value = draft.text === undefined ? own?.text : draft.text
  const inherited = selected(
    prompts.filter(p => p !== own),
    target,
  )
  const editing = !target || value != null
  const original = initial(
    { ...current, prOnly: draft.prOnly ?? current.prOnly, review: draft.review ?? current.review },
    scene,
  )
  const text = value ?? inherited?.text ?? original
  const length = promptLength(text)
  const over = length.over > 0
  const change = {
    kind: "scene" as const,
    scene,
    git,
    target,
    text: !target && value === original ? null : (value ?? null),
    prOnly: draft.prOnly,
    on: draft.on ?? enabled(settings, scene),
    review: draft.review ?? settings.review ?? ("before" as const),
  }
  const allowed = useAllowedOn(SAVE.id, { project, change }).ok
  const saved = promptText(current, scene, target)
  const settle = useHoldUnfinished(
    kit,
    {
      on: { record: { kind: PROJECT, id: project } },
      form: edit ? JSON.stringify([scene, git, target?.program, target?.model]) : "closed",
    },
    saved,
    draft.text ?? saved,
    restored => {
      if (edit && allowed) setDraft({ ...draft, git, text: restored })
    },
  )
  const preview = changed(settings, change) ?? settings
  const view = isCommon(scene) ? local : preview
  const review = reviewTime(view)
  // 前後どちらの確認も同じ文を使う。選んだ側だけを追う。
  const selectedScene = edit && position(edit.scene, review === "after" || (review === "both" && !!edit.after))
  // シートを除いた一覧の中だけで選んだカードを見せる。枠の最大化や幅の変化にも追従する。
  useLayoutEffect(() => {
    const area = list.current
    if (!selectedScene || !area) return
    const card = area.querySelector<HTMLElement>(`[data-position="${selectedScene}"]`)
    if (!card) return
    const reveal = () => {
      const bounds = area.getBoundingClientRect()
      const box = card.getBoundingClientRect()
      if (box.top < bounds.top) area.scrollTop += box.top - bounds.top - 4
      else if (box.bottom > bounds.bottom) area.scrollTop += box.bottom - bounds.bottom + 4
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(area)
    observer.observe(card)
    if (area.firstElementChild) observer.observe(area.firstElementChild)
    return () => observer.disconnect()
  }, [selectedScene])
  const dirty = Object.keys(draft).length > 0
  const tabs: Target[] = [...programs]
  for (const item of [...prompts.map(p => p.target), target]) {
    if (item && !tabs.some(m => sameTarget(item, m))) tabs.push(item)
  }
  const available = models.filter(m => !tabs.some(tab => sameTarget(tab, m)))
  const total = PROJECT_SCENES.reduce(
    (sum, s) => sum + (s !== "stall" && applies(view, s) && enabled(view, s) ? promptText(view, s, target).length : 0),
    0,
  )
  const reset = () => {
    settle()
    put(undefined)
    setPending(undefined)
    setProblem("")
    setAdding(false)
  }
  function leave(go?: () => void) {
    if (saving) return
    if (dirty) setPending({ go })
    else {
      reset()
      go?.()
    }
  }
  const unused = scene === "stall" && !guarded(local, "goOnNudge")
  const [guarding, setGuarding] = useState(false)
  // 守りの入り切りは、文の下書きと別に、押したときに保存する
  async function switchGuard(guard: Guard, on: boolean) {
    setGuarding(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change: { kind: "guard", guard, on } })
    setGuarding(false)
    if (!result.ok) setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
  }
  async function save() {
    if (!allowed || stale || over) return
    // 答えが届くとシートを閉じるので、待つ間はほかへ移るボタンを押せない見た目にする（ボードの切り替えは onSaving で頼む）
    setSaving(true)
    onSaving(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change })
    setSaving(false)
    onSaving(false)
    if (!result.ok) {
      setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
      return
    }

    reset()
  }
  useLayoutEffect(() => registerLeave(leave))
  useLayoutEffect(() => {
    if (pending && panel.current) panel.current.scrollTop = panel.current.scrollHeight
  }, [pending])
  const number = new Intl.NumberFormat(lang)
  function title(s: Scene) {
    if (s === "review" && view.git === "none") return t("Result review")
    if (s !== "deliver") return t(s)
    switch (local.git) {
      case "direct":
        return t("commit")
      case "pr":
        return t("submit")
      case "merge":
        return t("integrate")
      default:
        return t("deliver")
    }
  }
  function timing(time: (typeof TIMES)[number]): string {
    if (time === "both" && (view.git === "direct" || view.git === "pr"))
      return [timing("before"), timing("after")].join(" / ")
    if (time === "both" || time === "never") return t(time)
    const before = time === "before"
    switch (view.git) {
      case "direct":
        return t(before ? "beforeCommit" : "afterCommit")
      case "none":
        return t("Receive review")
      case "pr":
        return t(before ? "beforePush" : view.prOnly ? "afterPR" : "afterMerge")
      default:
        return t(time)
    }
  }
  function card(s: Scene, index?: number, arrow?: string) {
    const record = s === scene ? preview : isCommon(s) ? shared : local
    const on = enabled(record, s)
    const after = s === "review" && index !== steps.indexOf("build") + 1
    const key = position(s, after)
    const active = selectedScene === key
    const operation = s === "deliver" && local.git && local.git !== "none" ? local.git : undefined
    const select = (toggle: boolean) => {
      const next: Edit["draft"] = toggle
        ? s === "review"
          ? { review: on ? "never" : "before" }
          : { on: !on, git: sceneGit(s, record) }
        : {}
      if (edit && s === scene) {
        put({ ...edit, after, draft: toggle ? { ...draft, ...next, git } : draft })
      } else leave(() => put({ scene: s, after, draft: next }))
    }
    return (
      <div
        key={key}
        data-position={key}
        className={s === "stall" && !guarded(local, "goOnNudge") ? `${styles.card} ${styles.unused}` : styles.card}
        data-selected={active}
        data-off={!on}
        data-git={!!operation}
      >
        <button
          type="button"
          className={styles.node}
          disabled={saving}
          aria-label={title(s)}
          aria-pressed={active}
          onClick={() => select(false)}
        >
          <span className={styles.num}>{index !== undefined && number.format(index + 1)}</span>
          <b>{title(s)}</b>
          <small>
            {operation
              ? t(operation === "direct" ? "git commit" : operation === "pr" ? "git push" : "git merge")
              : on && (s === "ask" || s === "review" || (s === "complete" && review === "never"))
                ? t("Send mail")
                : promptsFor(record, s).length > 0
                  ? t("Customized")
                  : ""}
          </small>
        </button>
        <button
          type="button"
          role="switch"
          disabled={!allowed || saving}
          aria-label={title(s)}
          aria-checked={on}
          className={styles.toggle}
          onClick={() => select(true)}
        >
          {t(on ? "On" : "Off")}
        </button>
        {arrow && (
          <span aria-hidden="true" className={styles.arrow} data-down={arrow === "↓"}>
            {arrow}
          </span>
        )}
      </div>
    )
  }
  const steps: Scene[] = ["receive", "ask", "answer"]
  if (applies(view, "branch")) steps.push("branch")
  steps.push("build")
  if (review !== "after") steps.push("review")
  if (applies(view, "deliver")) steps.push("deliver")
  if (applies(view, "mergePR")) steps.push("mergePR")
  if (review === "after" || review === "both") steps.push("review")
  steps.push("complete")
  const columns = Math.max(4, Math.ceil(steps.length / 2))
  const dismiss = () => leave()
  return (
    <div className={styles.screen} aria-busy={saving}>
      <div
        className={styles.scroll}
        ref={el => {
          list.current = el
          return listScroll(el)
        }}
      >
        <div className={styles.content}>
          <header className={styles.row}>
            <b>{t("Workflow")}</b>
            <HelpButton text={t("Help")} label={t("About workflows")} />
            <span className={styles.space} />
            {(["export", "import"] as const).map(mode => {
              const title = t(mode === "export" ? "Export workflow" : "Import workflow")
              return (
                <Tip key={mode} text={title}>
                  <IconButton
                    label={title}
                    disabled={saving || (mode === "import" && !canImport)}
                    title={undefined}
                    onClick={() => leave(() => actions.openDialog(TRANSFER_DIALOG.id, { project, mode }))}
                  >
                    <LineIcon size={18}>
                      <path
                        d={
                          mode === "export" ? "M12 15V4M7 9l5-5 5 5M4 14v6h16v-6" : "M12 4v11M7 10l5 5 5-5M4 14v6h16v-6"
                        }
                      />
                    </LineIcon>
                  </IconButton>
                </Tip>
              )
            })}
          </header>
          {local.source && (
            <small>
              {t("Last import")} ·{" "}
              {typeof local.source === "object"
                ? t("Mail") + " · " + local.source.sender
                : local.source === "file"
                  ? t("File")
                  : local.source}
            </small>
          )}
          <div className={styles.flow} data-columns={columns}>
            {steps.slice(0, columns).map((s, i) => card(s, i, i === columns - 1 ? "↓" : "→"))}
          </div>
          <div className={styles.steps} data-columns={columns}>
            {steps.slice(columns).map((s, i) => card(s, columns + i, columns + i + 1 < steps.length ? "←" : undefined))}
          </div>
          <div className={styles.git}>
            <small>{t("Git")}</small>
            <small>
              {t(local.git === "merge" ? "Short merge" : local.git === "pr" ? "Short PR" : (local.git ?? "Not set"))}
            </small>
            <ActionButton disabled={saving} onClick={() => leave(() => actions.openDialog(GIT_DIALOG.id, { project }))}>
              {t("Change")}
            </ActionButton>
          </div>
          <b>{t("Events")}</b>
          <div className={styles.events}>
            {card("stall")}
            {card("refresh")}
          </div>
          <section className={styles.shared}>
            <div className={styles.row}>
              <b>{t("Common")}</b>
              <small>{t("All projects")}</small>
              {shared.source && (
                <small>
                  {t("Last import")} ·{" "}
                  {typeof shared.source === "object"
                    ? t("Mail") + " · " + shared.source.sender
                    : shared.source === "file"
                      ? t("File")
                      : shared.source}
                </small>
              )}
            </div>
            <div className={styles.flow}>{COMMON_SCENES.map(s => card(s))}</div>
          </section>
        </div>
      </div>
      {confirming && (
        <Confirm
          message={t("Save workflow")}
          detail={[t("Save timing"), t("Next read"), t("Sent requests")]}
          ok={t("Save")}
          cancel={t("Cancel")}
          onCancel={() => setConfirming(false)}
          onOk={() => {
            setConfirming(false)
            void save()
          }}
        />
      )}
      {edit && (
        <section
          ref={el => {
            panel.current = el
            return panelScroll(el)
          }}
          className={styles.panel}
          aria-label={title(scene)}
        >
          <div className={styles.row}>
            <b>{title(scene)}</b>
            {scene === "review" ? (
              TIMES.filter(time => view.git !== "none" || time === "before" || time === "never").map(time => (
                <label key={time}>
                  <input
                    type="radio"
                    disabled={!allowed || saving}
                    name={radio}
                    checked={review === time}
                    onChange={() => setDraft({ ...draft, review: time })}
                  />
                  {timing(time)}
                </label>
              ))
            ) : scene === "deliver" ? (
              <small>{t(git ?? "Not set")}</small>
            ) : (
              !isCommon(scene) && scene !== "stall" && <small>{t("On assignment")}</small>
            )}
            <span className={styles.space} />
            <IconButton label={t("Close")} disabled={saving} onClick={dismiss}>
              ×
            </IconButton>
          </div>
          {scene === "review" && review === "both" && <small>{t("Both help")}</small>}
          {scene === "complete" && git === "pr" && (
            <div className={styles.row}>
              {[false, true].map(only => (
                <label key={String(only)}>
                  <input
                    type="radio"
                    name={radio}
                    checked={!!view.prOnly === only}
                    disabled={!allowed || saving}
                    onChange={() => setDraft({ ...draft, git, prOnly: only })}
                  />
                  {t(only ? "Until PR" : "Until merge")}
                </label>
              ))}
            </div>
          )}
          <div className={styles.tabs}>
            {[undefined, ...tabs].map(tab => (
              <button
                key={targetKey(tab)}
                type="button"
                disabled={saving}
                aria-pressed={sameTarget(tab, target)}
                onClick={() => {
                  if (!sameTarget(tab, target)) leave(() => setTarget(tab))
                }}
              >
                {tab ? label(tab) : t("Default")}
              </button>
            ))}
            <button
              type="button"
              disabled={saving}
              aria-label={t("Add")}
              aria-expanded={adding}
              onClick={() => setAdding(!adding)}
            >
              ＋
            </button>
            {target && editing && <small>{t("Editing {name}", { name: label(target) })}</small>}
          </div>
          {adding && (
            <div className={styles.row}>
              {available.length === 0
                ? t("Empty")
                : available.map(m => (
                    <ActionButton key={targetKey(m)} disabled={saving} onClick={() => leave(() => setTarget(m))}>
                      {label(m)}
                    </ActionButton>
                  ))}
            </div>
          )}
          {!editing && (
            <div className={styles.row}>
              <span>{t("Using text from {name}", { name: inherited?.target?.program ?? t("Default") })}</span>
              <ActionButton disabled={!allowed || saving} onClick={() => setDraft({ ...draft, git, text })}>
                {t("Write")}
              </ActionButton>
            </div>
          )}
          <TextArea
            className={unused ? `${controlClass} ${styles.unused}` : controlClass}
            aria-label={title(scene)}
            aria-invalid={over}
            aria-describedby={countId}
            rows={6}
            readOnly={!allowed || !editing || saving}
            value={text}
            onChange={e => setDraft({ ...draft, git, text: e.target.value })}
          />
          {guardsOf(scene).length > 0 && (
            <section className={styles.guards}>
              <b>{t("Guards")}</b>
              <small>{t("Immediate")}</small>
              {guardsOf(scene).map(guard => (
                <div key={guard} className={styles.row}>
                  <Switch
                    label={t(guard)}
                    checked={guarded(settings, guard)}
                    disabled={
                      !allowed || guarding || (scene === "review" && (review === "never" || local.review === "never"))
                    }
                    onChange={on => void switchGuard(guard, on)}
                  />
                  <span>{t(guard)}</span>
                  <HelpButton label={t(guard)} text={t(GUARD_HELP[guard])} />
                </div>
              ))}
            </section>
          )}
          <div className={styles.row}>
            {(() => {
              const lengthText = over
                ? t("{count} / {limit} characters · {over} over", {
                    count: number.format(length.count),
                    limit: number.format(length.limit),
                    over: number.format(length.over),
                  })
                : t("{count} / {limit} characters", {
                    count: number.format(length.count),
                    limit: number.format(length.limit),
                  })
              const template = t("{length} · {total} on assignment", { total: number.format(total) })
              const mark = "{length}"
              const at = template.indexOf(mark)
              return (
                <small id={countId} role={over ? "status" : undefined}>
                  {over && at >= 0 ? (
                    <>
                      {template.slice(0, at)}
                      <span className={styles.over}>{lengthText}</span>
                      {template.slice(at + mark.length)}
                    </>
                  ) : (
                    t("{length} · {total} on assignment", { length: lengthText, total: number.format(total) })
                  )}
                </small>
              )
            })()}
            <span className={styles.space} />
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
                    pending.go?.()
                  }}
                >
                  {t("Apply")}
                </ActionButton>
              </div>
            ) : (
              <div className={styles.row}>
                {editing && (
                  <ActionButton
                    disabled={!allowed || value == null || saving}
                    onClick={() => setDraft({ ...draft, git, text: null })}
                  >
                    {t(target ? "Inherit" : "Reset")}
                  </ActionButton>
                )}
                <span className={styles.space} />
                <ActionButton disabled={saving} onClick={dismiss}>
                  {t("Cancel")}
                </ActionButton>
                <ActionButton
                  primary
                  disabled={!allowed || !dirty || saving || stale || over || (value != null && !value.trim())}
                  onClick={() => setConfirming(true)}
                >
                  {t("Save")}
                </ActionButton>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
