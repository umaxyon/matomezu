// ワークフローの図。場面のカードを進む順に並べ、選ぶと編集を開く。
import { useLayoutEffect, useRef } from "react"
import { PROBE_ARG, Slot, useActions, useAllowedOn, useMessages, useSettings } from "../../plugin-api/ui"
import { ActionButton, HelpButton, IconButton, LineIcon, Tip, useAnchorsScroll } from "../base/ui"
import { kit } from "./kit"
import { cardKey, flowScenes, shownTitle } from "./scene-edit"
import { type Edit, GIT_DIALOG, TRANSFER_DIALOG, WORKFLOW_TOOLS } from "./screen"
import {
  COMMON_SCENES,
  empty,
  enabled,
  guarded,
  isCommon,
  promptsFor,
  type Scene,
  type Settings,
  sceneGit,
} from "./settings"
import { exported, IMPORT } from "./transfer"
import type { WorkflowEdit } from "./use-workflow-edit"
import styles from "./Workflow.module.css"

type MapProps = Pick<WorkflowEdit, "local" | "shared" | "edit" | "now" | "allowed" | "saving" | "put" | "leave">

export function WorkflowMap({ project, ...props }: MapProps & { project: string }) {
  const { local, shared, now, saving, leave } = props
  const t = useMessages(kit)
  const actions = useActions()
  const canImport = useAllowedOn(IMPORT.id, {
    project,
    expected: PROBE_ARG,
    source: "file",
    file: exported(empty(project)),
    keepGit: false,
  }).ok
  const list = useRef<HTMLDivElement>(null)
  const listScroll = useAnchorsScroll(kit.name("steps"))
  const { selectedCard } = now
  // シートを除いた一覧の中だけで選んだカードを見せる。枠の最大化や幅の変化にも追従する。
  useLayoutEffect(() => {
    const area = list.current
    if (!selectedCard || !area) return
    const card = area.querySelector<HTMLElement>(`[data-position="${selectedCard}"]`)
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
  }, [selectedCard])
  const steps = flowScenes(now.view)
  const columns = Math.max(4, Math.ceil(steps.length / 2))
  const card = (scene: Scene, index?: number, arrow?: string) => {
    const after = scene === "review" && index !== steps.indexOf("build") + 1
    return <SceneCard key={cardKey(scene, after)} {...props} scene={scene} after={after} index={index} arrow={arrow} />
  }
  return (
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
          <Slot name={WORKFLOW_TOOLS} props={{ project, disabled: saving, leave }} />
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
                      d={mode === "export" ? "M12 15V4M7 9l5-5 5 5M4 14v6h16v-6" : "M12 4v11M7 10l5 5 5-5M4 14v6h16v-6"}
                    />
                  </LineIcon>
                </IconButton>
              </Tip>
            )
          })}
        </header>
        <LastImport settings={local} />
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
            <LastImport settings={shared} />
          </div>
          <div className={styles.flow}>{COMMON_SCENES.map(s => card(s))}</div>
        </section>
      </div>
    </div>
  )
}

function LastImport({ settings: { source } }: { settings: Settings }) {
  const t = useMessages(kit)
  if (!source) return null
  return (
    <small>
      {t("Last import")} ·{" "}
      {typeof source === "object" ? t("Mail") + " · " + source.sender : source === "file" ? t("File") : source}
    </small>
  )
}

function SceneCard({
  local,
  shared,
  edit,
  now,
  allowed,
  saving,
  put,
  leave,
  scene,
  after,
  index,
  arrow,
}: MapProps & { scene: Scene; after: boolean; index: number | undefined; arrow: string | undefined }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const record = scene === now.scene ? now.preview : isCommon(scene) ? shared : local
  const on = enabled(record, scene)
  const key = cardKey(scene, after)
  const active = now.selectedCard === key
  const title = t(shownTitle(scene, now.view, local))
  const operation = scene === "deliver" && local.git && local.git !== "none" ? local.git : undefined
  const select = (toggle: boolean) => {
    const next: Edit["draft"] = toggle
      ? scene === "review"
        ? { review: on ? "never" : "before" }
        : { on: !on, git: sceneGit(scene, record) }
      : {}
    if (edit && scene === now.scene) {
      put({ ...edit, after, draft: toggle ? { ...now.draft, ...next, git: now.git } : now.draft })
    } else leave(() => put({ scene, after, draft: next }))
  }
  return (
    <div
      data-position={key}
      className={scene === "stall" && !guarded(local, "goOnNudge") ? `${styles.card} ${styles.unused}` : styles.card}
      data-selected={active}
      data-off={!on}
      data-git={!!operation}
    >
      <button
        type="button"
        className={styles.node}
        disabled={saving}
        aria-label={title}
        aria-pressed={active}
        onClick={() => select(false)}
      >
        <span className={styles.num}>{index !== undefined && new Intl.NumberFormat(lang).format(index + 1)}</span>
        <b>{title}</b>
        <small>
          {operation
            ? t(operation === "direct" ? "git commit" : operation === "pr" ? "git push" : "git merge")
            : on && (scene === "ask" || scene === "review" || (scene === "complete" && now.review === "never"))
              ? t("Send mail")
              : promptsFor(record, scene).length > 0
                ? t("Customized")
                : ""}
        </small>
      </button>
      <button
        type="button"
        role="switch"
        disabled={!allowed || saving}
        aria-label={title}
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
