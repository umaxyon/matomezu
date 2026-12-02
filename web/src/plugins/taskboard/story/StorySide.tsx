// ストーリーの地図で選んだ物の枠（ストーリーの地図の右）。
// ストーリーなら: 番号・様子（開始前・進行中・終了）と［終了させる］か［再開］・名前・期限・本文・ストーリープロンプト・進捗（レーンごとの枚数の円グラフと、完了の数）・［ボード表示］・消す（ごみ箱のアイコン）。
// 未登録のストーリーカードなら: 名前・期限・本文・ストーリープロンプト・消す。
// 入力Formは、離れたときに変わっていれば、ストーリーならその入力Formだけを直すアクションを、未登録のストーリーカードならその値でストーリーを足すアクションを 1 回行う（名前を空にして離れたら、元の名前に戻す）。
// 入力している入力Formは、ほかで同じストーリーが直されても書き換えない（離れたときに、その入力Formの今の値を入れ直す）。断られたら枠の中に出す
import { useEffect, useRef, useState } from "react"
import { useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { ActionButton, controlClass, Field, IconButton, Problem, TrashIcon } from "../../base/ui"
import { kit } from "../kit"
import type { Project } from "../project"
import type { Ticket } from "../ticket"
import { STORY_ADD, STORY_CLOSE, STORY_REMOVE, STORY_REOPEN, STORY_UPDATE } from "./actions"
import styles from "./StoryMap.module.css"
import { StoryProgress } from "./StoryProgress"
import { finishable, laneCountsOf, type StoryState, storyStateOf } from "./shown"
import { STORY_NAME_MAX, type Story, storyLabel } from "./story"
import type { Cell } from "./story-map"
import { useStoryRefusal } from "./useStoryRefusal"

type FieldKey = "name" | "due" | "body" | "prompt"
type Values = Record<FieldKey, string>
const FIELD_KEYS = ["name", "due", "body", "prompt"] as const
const STATE_TEXT: Record<StoryState, "Not started" | "In progress" | "Finished"> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  closed: "Finished",
}
const valuesOf = (s: Story): Values => ({ name: s.name, due: s.due ?? "", body: s.body, prompt: s.prompt })
const NO_STORY = "-" // 未登録のストーリーカードのとき、ストーリーに行うアクションを問う宛先（どのストーリーでもない）

// 枠に出す物: ストーリー（そのチケットと）か、未登録のストーリーカード（置いた目）
export type SideShown =
  | { kind: "story"; story: Story; tickets: readonly Ticket[] }
  | { kind: "unregistered-card"; pos: Cell }

export function StorySide({
  project,
  shown,
  onShowBoard,
  onAdded,
  onDiscard,
}: {
  project: Project
  shown: SideShown
  onShowBoard: () => void
  onAdded: (story: string) => void // 未登録のストーリーカードからストーリーを足した
  onDiscard: () => void // 未登録のストーリーカードを消した
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const nameInput = useRef<HTMLInputElement>(null)
  const story = shown.kind === "story" ? shown.story : undefined
  const tickets = shown.kind === "story" ? shown.tickets : []
  const values: Values = story ? valuesOf(story) : { name: t("New story"), due: "", body: "", prompt: "" }
  const [editing, setEditing] = useState<FieldKey | "none">("none")
  const [draft, setDraft] = useState<Values>(values)
  const { refused, check: done } = useStoryRefusal()
  const on = { record: story?.id ?? NO_STORY }
  const canUpdate = useAllowedOn(STORY_UPDATE.id, {}, on).ok
  const canAdd = useAllowedOn(STORY_ADD.id, { project: project.id, name: values.name }).ok
  const switching = useAllowedOn(story?.closed ? STORY_REOPEN.id : STORY_CLOSE.id, {}, on)
  const removing = useAllowedOn(STORY_REMOVE.id, {}, on)
  const canSwitch = switching.ok
  const canRemove = removing.ok
  const canEdit = story ? canUpdate : canAdd

  // 入力していない入力Formは、レコードの今の値にそろえる
  useEffect(() => {
    if (!story) return
    setDraft(d => {
      const next = { ...d }
      for (const k of FIELD_KEYS) if (k !== editing) next[k] = valuesOf(story)[k]
      return next
    })
  }, [story, editing])
  const isUnregistered = shown.kind === "unregistered-card"
  useEffect(() => {
    if (isUnregistered) nameInput.current?.select()
  }, [isUnregistered])

  // 入力Form k を離れた: 変わっていれば、ストーリーならその入力Formだけを直し、未登録のストーリーカードならその値で足す
  const leave = (k: FieldKey) => {
    setEditing("none")
    const v = draft[k]
    if (v === values[k]) return
    if (k === "name" && v.trim() === "") {
      setDraft(d => ({ ...d, name: values.name }))
      return
    }
    if (shown.kind === "story") {
      const args = k === "due" ? { due: v === "" ? "none" : v } : { [k]: v }
      done(actions.perform(STORY_UPDATE.id, args, on))
      return
    }
    const added = actions.perform(STORY_ADD.id, { project: project.id, name: values.name, pos: shown.pos, [k]: v })
    done(added)
    const id = added.ok ? (added.result as { story?: string } | undefined)?.story : undefined
    if (id) onAdded(id)
  }
  const field = (k: FieldKey) => ({
    value: draft[k],
    disabled: !canEdit,
    onFocus: () => setEditing(k),
    onBlur: () => leave(k),
    onChange: (e: { target: { value: string } }) => setDraft(d => ({ ...d, [k]: e.target.value })),
  })
  const remove = () => {
    if (story) done(actions.perform(STORY_REMOVE.id, {}, on))
    else onDiscard()
  }

  return (
    <aside className={styles.side} aria-label={t("Story")}>
      <div className={styles.sideHead}>
        <span className={styles.sideLabel}>{story ? storyLabel(project.storyPrefix, story.number) : null}</span>
        {story ? (
          <StoryStateHead
            project={project}
            story={story}
            tickets={tickets}
            canSwitch={canSwitch}
            switchHidden={!canSwitch && switching.hidden === true}
            check={done}
          />
        ) : null}
      </div>
      <Field label={t("Story name")}>
        {id => (
          <input
            ref={nameInput}
            id={id}
            type="text"
            className={controlClass}
            maxLength={STORY_NAME_MAX}
            {...field("name")}
          />
        )}
      </Field>
      <Field label={t("Due date")}>
        {id => <input id={id} type="date" className={controlClass} {...field("due")} />}
      </Field>
      <Field label={t("Story body")}>
        {id => <textarea id={id} className={`${controlClass} ${styles.sideText}`} {...field("body")} />}
      </Field>
      <Field label={t("Story prompt")}>
        {id => <textarea id={id} className={`${controlClass} ${styles.sideText}`} {...field("prompt")} />}
      </Field>
      {story ? <StoryProgress counts={laneCountsOf(tickets, project)} doneLane={project.doneLane} /> : null}
      {refused ? <Problem>{refused}</Problem> : null}
      <div className={styles.sideButtons}>
        {story ? <ActionButton onClick={onShowBoard}>{t("Show board")}</ActionButton> : <span />}
        {/* ビジターの窓では、終わらせる・再開・消すボタンを出さない */}
        {canRemove || !removing.hidden ? (
          <IconButton
            className={styles.removeButton}
            label={t("Remove the story")}
            disabled={story ? !canRemove : false}
            onClick={remove}
          >
            <TrashIcon />
          </IconButton>
        ) : null}
      </div>
    </aside>
  )
}

// 枠の上の帯の右: 様子のラベルと、［終了させる］か［再開］
function StoryStateHead({
  project,
  story,
  tickets,
  canSwitch,
  switchHidden,
  check: done,
}: {
  project: Project
  story: Story
  tickets: readonly Ticket[]
  canSwitch: boolean
  switchHidden: boolean // 押せるかの答えが「出さない」（ビジターの窓）
  check: ReturnType<typeof useStoryRefusal>["check"] // 断られたら枠の中に出す
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const on = { record: story.id }
  const state = storyStateOf(story, tickets, project)
  return (
    <span className={styles.sideState}>
      <span className={styles.stateLabel} data-state={state}>
        {t(STATE_TEXT[state])}
      </span>
      {switchHidden ? null : story.closed ? (
        <ActionButton disabled={!canSwitch} onClick={() => done(actions.perform(STORY_REOPEN.id, {}, on))}>
          {t("Reopen")}
        </ActionButton>
      ) : finishable(story, tickets, project) ? (
        <ActionButton primary disabled={!canSwitch} onClick={() => done(actions.perform(STORY_CLOSE.id, {}, on))}>
          {t("Finish")}
        </ActionButton>
      ) : null}
    </span>
  )
}
