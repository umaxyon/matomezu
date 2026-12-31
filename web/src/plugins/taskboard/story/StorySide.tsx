// ストーリーの地図で選んだ物の枠（ストーリーの地図の右）。
// ストーリーなら: 上の帯に番号・期限・様子（開始前・進行中・終了）と［終了させる］か［再開］、その下に見出しの名前・本文・進捗（レーンごとの枚数の円グラフと、完了の数）・［ボード表示］・消す（ごみ箱のアイコン）。
// 未登録のストーリーカードなら: 上の帯に期限、その下に名前・本文・消す。
// 本文の見出しの右に、ストーリープロンプトのボタン（ダイアログで書く。利用者だけ。未登録のストーリーカードには出さない）。
// 期限は、「期限」の横のカレンダーで選び、選んだ日を右に出す（選んだときに直す。消すのはカレンダーの側で）。
// ほかの入力Formは、離れたときに書き始めの字から変わっていれば、ストーリーならその入力Formだけを直すアクションを、未登録のストーリーカードなら書いてある値の全部でストーリーを足すアクションを 1 回行う（名前を空にして離れたら、元の名前に戻す）。
// 入力している間は、ストーリーに編集ロックを掛け、ほかの窓で同じストーリーが直されても書き換えない（離れたときに、その入力Formの今の値を入れ直す）。断られたら枠の中に出す
// ストーリーなら、枠にアンカーを付ける（鳥ツールの伝言はストーリーに付く。カードとは別の id: storySideIdOf）
import { type Ref, useEffect, useMemo, useRef, useState } from "react"
import { useActions, useAllowedOn, useAllowedOnRecords, useHoldUnfinished, useMessages } from "../../../plugin-api/ui"
import { ActionButton, IconButton, joinRefs, Problem, TrashIcon, useAnchorRef, useRecordEditLock } from "../../base/ui"
import { CalendarIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import type { Ticket } from "../ticket"
import type { useStoryMapTour } from "../tour/map-refs"
import { STORY_ADD, STORY_CLOSE, STORY_REMOVE, STORY_REOPEN, STORY_UPDATE } from "./actions"
import { StoryBody, StoryPromptButton } from "./StoryBody"
import styles from "./StoryMap.module.css"
import { StoryNameField } from "./StoryNameField"
import { StoryProgress } from "./StoryProgress"
import { finishable, laneCountsOf, type StoryState, storyStateOf } from "./shown"
import { STORY, type Story, storyLabel, storySideIdOf } from "./story"
import type { Cell } from "./story-map"
import { useStoryRefusal } from "./useStoryRefusal"

type FieldKey = "name" | "due" | "body"
type Values = Record<FieldKey, string>
const FIELD_KEYS = ["name", "due", "body"] as const
// 書いている入力Form と、書き始めたときに保存してあった字（離れたときに、これから変わったかを見る。今のレコードの値と比べると、書いている間にほかで変わった値を、触っていない古い字で戻してしまう）
type Editing = { field: FieldKey; from: string } | { field: "none" }
const NOT_EDITING: Editing = { field: "none" }
const STATE_TEXT: Record<StoryState, "Not started" | "In progress" | "Finished"> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  closed: "Finished",
}
const valuesOf = (s: Story): Values => ({ name: s.name, due: s.due ?? "", body: s.body })

// 未登録のストーリーカードの本文を預ける名前（置いた目ごと）
const unregisteredFormOf = (shown: SideShown) =>
  `new-story-body:${JSON.stringify(shown.kind === "unregistered-card" ? shown.pos : null)}`

// 枠に出す物: ストーリー（そのチケットと）か、未登録のストーリーカード（置いた目）
export type SideShown =
  | { kind: "story"; story: Story; tickets: readonly Ticket[] }
  | { kind: "unregistered-card"; pos: Cell }

export function StorySide({
  project,
  shown,
  width,
  onShowBoard,
  onAdded,
  onDiscard,
  tour,
}: {
  project: Project
  shown: SideShown
  width: number
  onShowBoard: () => void
  onAdded: (story: string) => void // 未登録のストーリーカードからストーリーを足した
  onDiscard: () => void // 未登録のストーリーカードを消した
  tour: ReturnType<typeof useStoryMapTour> // 使い方のツアーのランドマークを付ける ref（ツアー用のプロジェクトの物だけ）
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const story = shown.kind === "story" ? shown.story : undefined
  const tickets = shown.kind === "story" ? shown.tickets : []
  const values: Values = story ? valuesOf(story) : { name: t("New story"), due: "", body: "" }
  const [editing, setEditing] = useState<Editing>(NOT_EDITING)
  const [draft, setDraft] = useState<Values>(values)
  const { refused, check: done } = useStoryRefusal()
  // 直せるかは登録したストーリーにだけ問う（未登録のストーリーカードは足せるかで決まる）
  const updatable = useAllowedOnRecords(STORY_UPDATE.id, {}, story ? [story.id] : [])
  const adding = useAllowedOn(STORY_ADD.id, { project: project.id, name: values.name })
  const canEdit = story ? updatable.has(story.id) : adding.ok
  useRecordEditLock(STORY.id, story && editing.field !== "none" ? [story.id] : [])

  // 入力していない入力Formは、レコードの今の値にそろえる
  useEffect(() => {
    if (!story) return
    setDraft(d => {
      const next = { ...d }
      for (const k of FIELD_KEYS) if (k !== editing.field) next[k] = valuesOf(story)[k]
      return next
    })
  }, [story, editing])

  // 入力Form k を書き始める（もう書いていれば、書き始めの字は変えない）
  const begin = (k: FieldKey) => setEditing(now => (now.field === k ? now : { field: k, from: values[k] }))
  // 入力Form k を離れた（期限は選んだ）: 変わっていれば、ストーリーならその入力Formだけを直し、未登録のストーリーカードなら書いてある値の全部で足す
  const leave = (k: FieldKey, v = draft[k]) => {
    setEditing(now => (now.field === k ? NOT_EDITING : now))
    if (v === (editing.field === k ? editing.from : values[k])) return
    if (k === "name" && v.trim() === "") {
      setDraft(d => ({ ...d, name: values.name }))
      return
    }
    if (shown.kind === "story") {
      const args = k === "due" ? { due: v === "" ? "none" : v } : { [k]: v }
      done(actions.perform(STORY_UPDATE.id, args, { record: shown.story.id }))
      return
    }
    const written: Values = { ...draft, [k]: v }
    const { name, due, body } = written
    const added = actions.perform(STORY_ADD.id, {
      project: project.id,
      name: name.trim() === "" ? values.name : name,
      pos: shown.pos,
      ...(due === "" ? {} : { due }),
      ...(body === "" ? {} : { body }),
    })
    done(added)
    const id = added.ok ? (added.result as { story?: string } | undefined)?.story : undefined
    if (id) onAdded(id)
  }
  // 本文は書きかけ置き場にも預ける（読み直したあと、同じストーリーを開くと戻る）。戻した本文は、直せるストーリーなら書いている途中の形で出す
  // （入力Form を閉じたままだと、レコードにそろえるときに消える）。未登録のストーリーカードは、名前を書けるように閉じたまま持ち、足すときに付ける
  useHoldUnfinished(
    kit,
    story
      ? { on: { record: { kind: STORY.id, id: story.id } }, form: "body" }
      : {
          on: { record: { kind: PROJECT.id, id: project.id } },
          form: unregisteredFormOf(shown),
        },
    editing.field === "body" ? editing.from : values.body,
    draft.body,
    body => {
      setDraft(d => ({ ...d, body }))
      if (story && canEdit && body !== values.body) begin("body")
    },
  )
  // 詳細にアンカーを付ける（鳥ツールで押すか囲むと、伝言はストーリーに付き、スタンドは詳細のそばに出る）
  const anchorRef = useAnchorRef()
  const id = story?.id
  const sideRef = tour?.side
  const frame = useMemo(() => {
    if (id === undefined) return undefined
    const anchor = anchorRef(storySideIdOf(id), { subject: STORY.id, id })
    return sideRef ? joinRefs<HTMLElement>(anchor, sideRef) : anchor
  }, [anchorRef, id, sideRef])

  return (
    <aside ref={frame} className={styles.side} style={{ width }} aria-label={t("Story")}>
      <div className={styles.sideHead}>
        <span ref={story ? tour?.number : undefined} className={styles.sideLabel}>
          {story ? storyLabel(project.storyPrefix, story.number) : null}
        </span>
        <span className={styles.sideHeadEnd}>
          <DueField
            value={draft.due}
            disabled={!canEdit}
            onPick={due => {
              setDraft(d => ({ ...d, due }))
              leave("due", due)
            }}
          />
          {story ? (
            <StoryStateHead project={project} story={story} tickets={tickets} check={done} finishRef={tour?.finish} />
          ) : null}
        </span>
      </div>
      <StoryNameField
        // 未登録のストーリーカードを移るたびに、初めから入力Form で出し直す
        key={shown.kind === "unregistered-card" ? JSON.stringify(shown.pos) : "story"}
        value={draft.name}
        fresh={shown.kind === "unregistered-card"}
        canEdit={canEdit}
        onFocus={() => begin("name")}
        onBlur={() => leave("name")}
        onChange={name => setDraft(d => ({ ...d, name }))}
      />
      <StoryBody
        of={story ? story.id : unregisteredFormOf(shown)}
        value={draft.body}
        canEdit={canEdit}
        writing={editing.field === "body"}
        onWrite={() => begin("body")}
        onBlur={() => leave("body")}
        onChange={body => setDraft(d => ({ ...d, body }))}
        prompt={story ? <StoryPromptButton story={story} buttonRef={tour?.prompt} /> : undefined}
      />
      {story ? (
        <StoryProgress ref={tour?.progress} counts={laneCountsOf(tickets, project)} doneLane={project.doneLane} />
      ) : null}
      {refused ? <Problem>{refused}</Problem> : null}
      <div className={styles.sideButtons}>
        <span ref={story ? tour?.board : undefined}>
          {story ? <ActionButton onClick={onShowBoard}>{t("Show board")}</ActionButton> : null}
        </span>
        {/* ビジターの窓では、終わらせる・再開・消すボタンを出さない */}
        {story ? (
          <RemoveStoryButton story={story} check={done} />
        ) : adding.ok || !adding.hidden ? (
          <RemoveButton disabled={false} onClick={onDiscard} />
        ) : null}
      </div>
    </aside>
  )
}

// 期限（枠の上の帯の、様子のラベルの左）: 名前の横のカレンダーのボタンで、ブラウザの日付の選びを開き、選んだ日を右に出す（日付の入力Formは見せない）
function DueField({ value, disabled, onPick }: { value: string; disabled: boolean; onPick: (due: string) => void }) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={styles.due}>
      <span className={styles.dueName}>{t("Due date")}</span>
      <span className={styles.duePicker}>
        <IconButton
          small
          label={t("Pick the due date")}
          disabled={disabled}
          onClick={() => input.current?.showPicker()}
        >
          <CalendarIcon />
        </IconButton>
        <input
          ref={input}
          type="date"
          className={styles.dueInput}
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          disabled={disabled}
          onChange={e => onPick(e.target.value)}
        />
      </span>
      {value === "" ? null : (
        <span className={styles.dueDate} data-due>
          {value}
        </span>
      )}
    </div>
  )
}

// 消すボタン（ごみ箱のアイコン）
function RemoveButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const t = useMessages(kit)
  return (
    <IconButton className={styles.removeButton} label={t("Remove the story")} disabled={disabled} onClick={onClick}>
      <TrashIcon size={20} />
    </IconButton>
  )
}

// 登録したストーリー story を消すボタン（ビジターの窓では出さない）。押してから常駐の答えが届くまでは押せない
// （完了したチケットのあるストーリーは、消えるまでに間がある）。消えれば枠ごと無くなるので、押せる形に戻すのは断られたときだけ
function RemoveStoryButton({
  story,
  check: done,
}: {
  story: Story
  check: ReturnType<typeof useStoryRefusal>["check"]
}) {
  const actions = useActions()
  const on = { record: story.id }
  const removing = useAllowedOn(STORY_REMOVE.id, {}, on)
  const [sent, setSent] = useState(false)
  if (!removing.ok && removing.hidden) return null
  const remove = async () => {
    setSent(true)
    const answer = await actions.performConfirmed(STORY_REMOVE.id, {}, on)
    if (!answer.ok) setSent(false)
    done(answer)
  }
  return <RemoveButton disabled={!removing.ok || sent} onClick={() => void remove()} />
}

// 枠の上の帯の右: 様子のラベルと、［終了させる］か［再開］（ビジターの窓では出さない）
function StoryStateHead({
  project,
  story,
  tickets,
  check: done,
  finishRef,
}: {
  project: Project
  story: Story
  tickets: readonly Ticket[]
  check: ReturnType<typeof useStoryRefusal>["check"] // 断られたら枠の中に出す
  finishRef: Ref<HTMLSpanElement> | undefined
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const on = { record: story.id }
  const switching = useAllowedOn(story.closed ? STORY_REOPEN.id : STORY_CLOSE.id, {}, on)
  const canSwitch = switching.ok
  const switchHidden = !canSwitch && switching.hidden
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
        <span ref={finishRef}>
          <ActionButton primary disabled={!canSwitch} onClick={() => done(actions.perform(STORY_CLOSE.id, {}, on))}>
            {t("Finish")}
          </ActionButton>
        </span>
      ) : null}
    </span>
  )
}
