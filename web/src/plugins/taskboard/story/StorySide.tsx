// ストーリーの地図で選んだストーリーの枠（ストーリーの地図の右）: 番号・様子（開始前・進行中・終了）と［終了させる］か［再開］・名前・期限・本文・ストーリープロンプト・進捗（完了のレーンのチケットの数と全部の数）・［ボード表示］・消す（ごみ箱のアイコン）。
// 入力Formは、離れたときに変わっていれば、その入力Formだけを直すアクションを 1 回行う（名前を空にして離れたら、元の名前に戻す）。
// 入力している入力Formは、ほかで同じストーリーが直されても書き換えない（離れたときに、その入力Formの今の値を入れ直す）。断られたら枠の中に出す
import { useEffect, useRef, useState } from "react"
import { useActions, useAllowedOn, useMessages } from "../../../plugin-api/ui"
import { ActionButton, controlClass, Field, IconButton, Problem, TrashIcon } from "../../base/ui"
import { kit } from "../kit"
import type { Project } from "../project"
import type { Ticket } from "../ticket"
import { STORY_CLOSE, STORY_REMOVE, STORY_REOPEN, STORY_UPDATE } from "./actions"
import styles from "./StoryMap.module.css"
import { finishable, progressOf, type StoryState, storyStateOf } from "./shown"
import { STORY_NAME_MAX, type Story, storyLabel } from "./story"
import { useStoryRefusal } from "./useStoryRefusal"

type FieldKey = "name" | "due" | "body" | "prompt"
const STATE_TEXT: Record<StoryState, "Not started" | "In progress" | "Finished"> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  closed: "Finished",
}
const fieldValue = (s: Story, k: FieldKey): string => (k === "due" ? (s.due ?? "") : s[k])

export function StorySide({
  project,
  story,
  tickets,
  focusName,
  onShowBoard,
}: {
  project: Project
  story: Story
  tickets: readonly Ticket[] // このストーリーのチケット
  focusName: boolean // 足したばかり: 名前の入力Formに入力を移す
  onShowBoard: () => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const nameInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState<FieldKey | "none">("none")
  const [draft, setDraft] = useState<Record<FieldKey, string>>(() => ({
    name: story.name,
    due: story.due ?? "",
    body: story.body,
    prompt: story.prompt,
  }))
  const { refused, check: done } = useStoryRefusal()
  const on = { record: story.id }
  const canUpdate = useAllowedOn(STORY_UPDATE.id, {}, on).ok
  const canSwitch = useAllowedOn(story.closed ? STORY_REOPEN.id : STORY_CLOSE.id, {}, on).ok
  const canRemove = useAllowedOn(STORY_REMOVE.id, {}, on).ok

  // 入力していない入力Formは、レコードの今の値にそろえる
  useEffect(() => {
    setDraft(d => {
      const next = { ...d }
      for (const k of ["name", "due", "body", "prompt"] as const) if (k !== editing) next[k] = fieldValue(story, k)
      return next
    })
  }, [story, editing])
  useEffect(() => {
    if (focusName) nameInput.current?.select()
  }, [focusName])

  // 入力Form k を離れた: 変わっていれば、その入力Formだけを直す
  const leave = (k: FieldKey) => {
    setEditing("none")
    const v = draft[k]
    if (v === fieldValue(story, k)) return
    if (k === "name" && v.trim() === "") {
      setDraft(d => ({ ...d, name: story.name }))
      return
    }
    const args = k === "due" ? { due: v === "" ? "none" : v } : { [k]: v }
    done(actions.perform(STORY_UPDATE.id, args, on))
  }
  const field = (k: FieldKey) => ({
    value: draft[k],
    disabled: !canUpdate,
    onFocus: () => setEditing(k),
    onBlur: () => leave(k),
    onChange: (e: { target: { value: string } }) => setDraft(d => ({ ...d, [k]: e.target.value })),
  })
  const state = storyStateOf(story, tickets, project)
  const p = progressOf(tickets, project.doneLane)
  const progress =
    p.done === undefined ? t("Tickets {all}", { all: p.all }) : t("Done {done} / {all}", { done: p.done, all: p.all })

  return (
    <aside className={styles.side} aria-label={t("Story")}>
      <div className={styles.sideHead}>
        <span className={styles.sideLabel}>{storyLabel(project.storyPrefix, story.number)}</span>
        <span className={styles.sideState}>
          <span className={styles.stateLabel} data-state={state}>
            {t(STATE_TEXT[state])}
          </span>
          {story.closed ? (
            <ActionButton disabled={!canSwitch} onClick={() => done(actions.perform(STORY_REOPEN.id, {}, on))}>
              {t("Reopen")}
            </ActionButton>
          ) : finishable(story, tickets, project) ? (
            <ActionButton primary disabled={!canSwitch} onClick={() => done(actions.perform(STORY_CLOSE.id, {}, on))}>
              {t("Finish")}
            </ActionButton>
          ) : null}
        </span>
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
      <div className={styles.progress}>
        <span>{t("Progress")}</span>
        <span>{progress}</span>
      </div>
      {refused ? <Problem>{refused}</Problem> : null}
      <div className={styles.sideButtons}>
        <ActionButton onClick={onShowBoard}>{t("Show board")}</ActionButton>
        <IconButton
          className={styles.removeButton}
          label={t("Remove the story")}
          disabled={!canRemove}
          onClick={() => done(actions.perform(STORY_REMOVE.id, {}, on))}
        >
          <TrashIcon />
        </IconButton>
      </div>
    </aside>
  )
}
