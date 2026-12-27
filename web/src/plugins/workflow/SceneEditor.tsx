// 選んだ場面の編集。プロンプトを対象ごとに書き分け、守りを入り切りする。変更は保存までプレビューにとどめる。
import { useId, useLayoutEffect, useRef } from "react"
import { useMessages, useSettings } from "../../plugin-api/ui"
import {
  ActionButton,
  controlClass,
  HelpButton,
  IconButton,
  Problem,
  Switch,
  TextArea,
  TextAround,
  useAnchorsScroll,
} from "../base/ui"
import { kit } from "./kit"
import { assignmentLength, shownTitle } from "./scene-edit"
import { type Guard, guarded, guardsOf, isCommon, sameTarget, type Target, TIMES } from "./settings"
import type { WorkflowEdit } from "./use-workflow-edit"
import styles from "./Workflow.module.css"

const GUARD_HELP = {
  reportChecks: "reportChecks help",
  stopUnaskedClose: "stopUnaskedClose help",
  worktreeNudge: "worktreeNudge help",
  mergeNudge: "mergeNudge help",
  goOnNudge: "goOnNudge help",
  showByMail: "showByMail help",
} as const satisfies Record<Guard, string>
const programs: Target[] = [{ program: "Claude" }, { program: "Codex" }]
const targetKey = (target?: Target) => JSON.stringify([target?.program, target?.model])
const label = (target: Target) => (target.model ? `${target.model} · ${target.program}` : target.program)

export function SceneEditor({
  models,
  onSave,
  local,
  now,
  allowed,
  saving,
  guarding,
  problem,
  adding,
  setAdding,
  pending,
  stay,
  discard,
  setDraft,
  setTarget,
  leave,
  switchGuard,
}: Omit<WorkflowEdit, "shared" | "edit" | "put" | "save"> & { models: readonly Target[]; onSave: () => void }) {
  const { scene, target, draft, settings, git, stale, prompts, value, inherited, editing, text } = now
  const { length, view, review, dirty } = now
  const t = useMessages(kit)
  const { lang } = useSettings()
  const radio = useId()
  const countId = useId()
  const panel = useRef<HTMLElement>(null)
  const panelScroll = useAnchorsScroll(kit.name("editor"))
  useLayoutEffect(() => {
    if (pending && panel.current) panel.current.scrollTop = panel.current.scrollHeight
  }, [pending])
  const title = t(shownTitle(scene, view, local))
  const over = length.over > 0
  const unused = scene === "stall" && !guarded(local, "goOnNudge")
  const tabs: Target[] = [...programs]
  for (const item of [...prompts.map(p => p.target), target]) {
    if (item && !tabs.some(m => sameTarget(item, m))) tabs.push(item)
  }
  const available = models.filter(m => !tabs.some(tab => sameTarget(tab, m)))
  const total = assignmentLength(view, target)
  const number = new Intl.NumberFormat(lang)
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
  return (
    <section
      ref={el => {
        panel.current = el
        return panelScroll(el)
      }}
      className={styles.panel}
      aria-label={title}
    >
      <div className={styles.row}>
        <b>{title}</b>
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
        <IconButton label={t("Close")} disabled={saving} onClick={() => leave()}>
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
      <div className={styles.field}>
        <TextArea
          className={unused ? `${controlClass} ${styles.unused}` : controlClass}
          aria-label={title}
          aria-invalid={over}
          aria-describedby={countId}
          rows={6}
          readOnly={!allowed || !editing || saving}
          value={text}
          onChange={e => setDraft({ ...draft, git, text: e.target.value })}
        />
        <small id={countId} className={styles.count} role={over ? "status" : undefined}>
          <TextAround text={t("{length} · {total} on assignment", { total: number.format(total) })} part="length">
            <span className={over ? styles.over : undefined}>{lengthText}</span>
          </TextAround>
        </small>
      </div>
      {guardsOf(scene).length > 0 && (
        <section className={styles.guards}>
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
          <small>{t("Immediate")}</small>
        </section>
      )}
      <div className={styles.row}>
        <span className={styles.space} />
        {stale && <Problem>{t("Changed")}</Problem>}
        {problem && <Problem>{problem}</Problem>}
        {pending ? (
          <div className={styles.row}>
            <b>{t("Discard")}</b>
            <ActionButton onClick={stay}>{t("Cancel")}</ActionButton>
            <ActionButton primary onClick={discard}>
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
            <ActionButton disabled={saving} onClick={() => leave()}>
              {t("Cancel")}
            </ActionButton>
            <ActionButton
              primary
              disabled={!allowed || !dirty || saving || stale || over || (value != null && !value.trim())}
              onClick={onSave}
            >
              {t("Save")}
            </ActionButton>
          </div>
        )}
      </div>
    </section>
  )
}
