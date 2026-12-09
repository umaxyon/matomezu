// 郵便箱の画面（郵便箱のスクリーンと、コントロールセンターのコンテンツエリアが描く）: 左にタブ（質問・AI・人と送信箱）と［書く］と、選んだタブの一覧（受信トレイは全選択・消すボタン・届いた郵便の行、送信箱はレターの行。OutboxLetterView）、右に選んだ郵便かレター。
// 行は 2 行（未読の印・送り手の鳥・送り手・時刻と、題・種類の印〈スロット mail-mark〉）。行を押すと選んで見たことにする（mail-seen）。行の左のチェックボックスでチェックした郵便は、消すボタン（ゴミ箱の絵）から確かめてまとめて消す（同じアクションバルク）。消すボタンの左の全選択は、今の範囲の消せる郵便を全部チェックする（全部チェックしていれば全部外す）。
// 受信トレイは INBOX_ROWS 通ずつ出し、下の帯で新しい方・古い方の範囲へ送る（範囲はこの見た目だけが持ち、履歴に積まない。外から選ばれた郵便が範囲の外なら、その範囲を出す）。
// チェックはタブと範囲ごとで、タブか範囲を替えると外れる。選んでいる郵便とタブはスクリーンの範囲のプラグイン状態（今のタブに無い・消えた郵便は、選んでいないのと同じ）。
// 右の郵便は、送り手の行（鳥か、人の送り手ならアバターと［返信］・送り手・時刻）・題・区切り・本文・添えた画像と［保存］（種類の shown が答える）・ボタンの並び。ボタンの並びは本文のすぐ下に置き、本文が長くて見える所を越えるときは見える所の下の端に留める。
// 送り手の鳥は、送り手が今も参加しているときだけ出す。
// 行き先のボタンは、上下に並んでいるブックスクリーンのカレントのステージを起点に「開く／分割で開く／左に開く／右に開く」、並んでいなければ「開く」1 つ（ブックを窓に出す）。開いても閉じない

import { type ReactNode, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { NO_STATE } from "../../../core/def/plugin-state"
import { enumValuesOf } from "../../../core/enum"
import { screenOfStage } from "../../../core/window"
import { NO_STAGE } from "../../../store/dialogs"
import { useMessages, useT } from "../../../ui/i18n"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { useActions, useAllowedOnRecords, useCoreCatalog } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { ActionButton } from "../dialog-host/FormParts"
import { ImageThumbs } from "../image-attach/ImageThumbs"
import { kit } from "../kit"
import { TRASH } from "../library/icons"
import type { Participant } from "../participant"
import { BirdFaceView } from "../participant/BirdFaceView"
import { useParticipants } from "../participant/hooks"
import { AvatarView } from "../settings/AvatarView"
import { useAnchorRef, useAnchorsScroll, useScreenRootRegionRef } from "../stand/anchors"
import { OneLineText } from "../text/OneLineText"
import { clampChars } from "../text/text"
import { IconButton } from "../utils/IconButton"
import { refusalMessage } from "../utils/refusal"
import { shownTime } from "../utils/shown-time"
import { Tip } from "../utils/Tip"
import { showBookInUpperRow, stageAboveLower } from "../window/lower-row"
import { MAIL_REMOVE, MAIL_SEEN, MAIL_VISITED } from "./actions"
import { usePersonSender } from "./addressees"
import { mailSenderBird } from "./bookmark-display"
import { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
import { useInboxRows, useMailbox, useOutboxLetterWritable, useShowMailPlaceAt } from "./hooks"
import {
  checkAllState,
  checkAllToggled,
  FIRST_SHOWN,
  INBOX_ROWS,
  type InboxShown,
  inboxFrom,
  isOutboxTab,
  type MailboxTab,
  OUTBOX_LETTER_TAB,
  shownSection,
  unreadInSection,
} from "./inbox"
import { INBOX_SECTION } from "./inbox-section"
import own from "./Mail.module.css"
import { MailBody } from "./MailBody"
import styles from "./MailboxView.module.css"
import { MatomezuMark } from "./MatomezuMark"
import { isRecordPlace, type Mail } from "./mail"
import { OutboxLetterReader, OutboxLetterRows } from "./OutboxLetterView"
import { type OpenChoice, type OpenChoices, openChoices, openStageOf } from "./open-choices"
import { GONE, mailPlace, placeNow } from "./place"
import { RecordPlaceButton } from "./RecordPlaceButton"
import { SaveImages } from "./SaveImages"
import { MAILBOX_SCOPE, MAILBOX_SCREEN } from "./screen"
import { shownOf } from "./shown"
import { MAIL_ACTIONS, MAIL_MARK } from "./slots"
import { MAILBOX_PICKED, MAILBOX_TAB } from "./states"
import { MAIL } from "./subject"
import { WriteMailIcon } from "./WriteMailIcon"

const TITLE_CHARS = 60 // 行に出す題の字数
const ROW_BIRD = 14 // 行の送り手の鳥の大きさ
const READER_BIRD = 18 // 右の郵便の送り手の鳥の大きさ
const NEWER = (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M10 3 5 8l5 5" />
  </svg>
)
const OLDER = (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="m6 3 5 5-5 5" />
  </svg>
)
const CHOICE_TITLES = {
  here: "Open",
  split: "Open in split",
  left: "Open on the left",
  right: "Open on the right",
} as const satisfies Record<OpenChoice, string>
// 上下に並んでいるブックスクリーンが無いときの行き先のボタン（ブックを窓に出す 1 つ）
const WINDOW_CHOICES: OpenChoices = { opens: ["here"], primary: "here" }

export function MailboxView({ className }: { className?: string }) {
  const t = useMessages(kit)
  const titleOf = useT()
  // 郵便箱の画面を名乗る（コントロールセンターの中に描いても、囲んだ所は郵便箱のスクリーンの物）
  const screenRef = useScreenRootRegionRef(
    { kind: "screen", id: MAILBOX_SCREEN.id },
    { name: kit.name("mailbox-view") },
  )
  const catalog = useCoreCatalog()
  const mailbox = useMailbox()
  const tab = usePluginState(kit, MAILBOX_TAB)
  const outbox = isOutboxTab(tab)
  // 区分のタブ（機能台帳に入った順）と、その後ろの送信箱のタブ
  const tabs = [
    ...enumValuesOf(catalog, INBOX_SECTION.id).map(v => ({
      key: v.id,
      tab: { section: v.id },
      title: titleOf(v.title),
      count: unreadInSection(catalog, mailbox, v.id),
      on: !outbox && shownSection(catalog, tab.section) === v.id,
    })),
    { key: "outbox", tab: OUTBOX_LETTER_TAB, title: t("Mail outbox"), count: 0, on: outbox },
  ]
  const setTab = useSetPluginState(kit, MAILBOX_TAB)
  const pickedState = usePluginState(kit, MAILBOX_PICKED)
  const setPicked = useSetPluginState(kit, MAILBOX_PICKED)
  const { perform, openDialog } = useActions()
  const writable = useOutboxLetterWritable()
  const participants = useParticipants()
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set())
  const [shown, setShown] = useState<InboxShown>(FIRST_SHOWN)
  const rows = useInboxRows(tab)
  const from = inboxFrom(rows, pickedState, shown)
  // 今のタブに無い・消えた郵便は、選んでいないのと同じ
  const picked = pickedState === NO_STATE ? undefined : rows.find(m => m.id === pickedState)
  const pick = (m: Mail) => {
    setPicked(m.id)
    if (!m.seenAt) perform(MAIL_SEEN.id, {}, { record: m.id })
  }
  const switchTab = (next: MailboxTab) => {
    setTab(next)
    setShown(FIRST_SHOWN)
    setChecked(new Set())
  }
  const toggleCheck = (id: string) =>
    setChecked(now => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const showFrom = (to: number) => {
    setShown({ from: to, anchor: pickedState })
    setChecked(new Set())
  }
  // 今の範囲に出す郵便と、そのうち消せる物（消せない物はチェックできない）
  const shownRows = rows.slice(from, from + INBOX_ROWS)
  const removable = useAllowedOnRecords(
    MAIL_REMOVE.id,
    {},
    shownRows.map(m => m.id),
  )
  // チェックした郵便のうち、まだ今のタブにある物
  const checkedRows = rows.filter(m => checked.has(m.id))
  const now = new Date()
  return (
    <section
      ref={screenRef}
      className={`${styles.pane} ${className ?? ""}`}
      aria-label={t("Mailbox")}
      data-key-scope={MAILBOX_SCOPE}
      tabIndex={-1}
    >
      <section className={styles.inbox} aria-label={outbox ? t("Mail outbox") : t("Inbox")}>
        <div className={styles.head}>
          <div className={styles.tabs} role="tablist">
            {tabs.map(({ key, tab: next, title, count, on }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={on}
                className={styles.tab}
                onClick={() => switchTab(next)}
              >
                {title}
                {count > 0 && <span className={styles.count}>{count}</span>}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={own.write}
            disabled={!writable}
            onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, {})}
          >
            <WriteMailIcon />
            {t("Write")}
          </button>
          {!outbox && (
            <>
              <CheckAll
                ids={shownRows.filter(m => removable.has(m.id)).map(m => m.id)}
                checked={checked}
                onChange={setChecked}
              />
              <RemoveChecked mails={checkedRows} onRemoved={() => setChecked(new Set())} />
            </>
          )}
        </div>
        {outbox ? (
          <OutboxLetterRows />
        ) : rows.length === 0 ? (
          <p className={styles.empty}>{t("No mail")}</p>
        ) : (
          <RowsList>
            {shownRows.map(m => (
              <Row
                key={m.id}
                mail={m}
                participants={participants}
                now={now}
                picked={m.id === picked?.id}
                removable={removable.has(m.id)}
                checked={checked.has(m.id)}
                onPick={() => pick(m)}
                onCheck={() => toggleCheck(m.id)}
              />
            ))}
          </RowsList>
        )}
        {!outbox && rows.length > INBOX_ROWS && (
          <div className={styles.range}>
            <IconButton small label={t("Newer mail")} disabled={from === 0} onClick={() => showFrom(from - INBOX_ROWS)}>
              {NEWER}
            </IconButton>
            <span>
              {t("{first}–{last} of {count}", {
                first: from + 1,
                last: Math.min(from + INBOX_ROWS, rows.length),
                count: rows.length,
              })}
            </span>
            <IconButton
              small
              label={t("Older mail")}
              disabled={from + INBOX_ROWS >= rows.length}
              onClick={() => showFrom(from + INBOX_ROWS)}
            >
              {OLDER}
            </IconButton>
          </div>
        )}
      </section>
      <section className={styles.reader}>
        {outbox ? <OutboxLetterReader /> : picked && <Reader mail={picked} participants={participants} />}
      </section>
    </section>
  )
}

function Row(p: {
  mail: Mail
  participants: readonly Participant[]
  now: Date
  picked: boolean
  removable: boolean // 消せなければ（認可ステップが止めたなど）、チェックできない
  checked: boolean
  onPick: () => void
  onCheck: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const m = p.mail
  const shown = shownOf(catalog, m, t)
  const title = clampChars(shown?.title ?? t("Mail"), TITLE_CHARS)
  // 種類が置いた行の印のウィジェット（無ければ印は無い）
  const markView = useKindView(MAIL_MARK, m.mail)
  const Mark = markView === NO_KIND_VIEW ? undefined : markView
  const bird = mailSenderBird(m, p.participants)
  const person = usePersonSender(m)
  const anchor = useAnchorRef() // 行にアンカーを付ける（鳥の道具で押すと、伝言はその手紙に付く）
  return (
    <li
      ref={anchor(m.id, { subject: MAIL.id, id: m.id })}
      className={styles.row}
      data-picked={p.picked}
      data-read={!!m.seenAt}
    >
      <input
        type="checkbox"
        className={styles.check}
        checked={p.checked}
        disabled={!p.removable}
        aria-label={t("Check {title}", { title })}
        onChange={p.onCheck}
      />
      <button type="button" className={styles.open} aria-current={p.picked} onClick={p.onPick}>
        <span className={styles.line}>
          <span className={own.unread} data-unread={!m.seenAt} />
          {bird && <BirdFaceView bird={bird.bird} palette={bird.palette} size={ROW_BIRD} />}
          {person && <AvatarView asset={person.avatar} size={ROW_BIRD} />}
          {m.senderKind === "matomezu" && <MatomezuMark size={ROW_BIRD} />}
          <OneLineText className={styles.from} text={person?.label ?? m.from} />
          <time className={styles.time}>{shownTime(m.sentAt, p.now)}</time>
        </span>
        <span className={styles.line}>
          <OneLineText className={styles.title} text={title} />
          {Mark && <Mark mail={m} />}
        </span>
      </button>
    </li>
  )
}

// 全選択（消すボタンの左）: 今の範囲の消せる郵便 ids を全部チェックしていればチェック、一部なら「−」。押すと、全部チェックしていれば全部外し、ほかは全部チェックする（ほかの範囲の郵便は触らない）。消せる郵便が無ければ押せない
function CheckAll(p: {
  ids: readonly string[]
  checked: ReadonlySet<string>
  onChange: (next: ReadonlySet<string>) => void
}) {
  const t = useMessages(kit)
  const state = checkAllState(p.ids, p.checked)
  return (
    <Tip text={t("Check all mail on this page")}>
      <input
        type="checkbox"
        className={styles.checkAll}
        checked={state === "all"}
        ref={el => {
          if (el) el.indeterminate = state === "some"
        }}
        disabled={p.ids.length === 0}
        aria-label={t("Check all mail on this page")}
        onChange={() => p.onChange(checkAllToggled(p.ids, p.checked))}
      />
    </Tip>
  )
}

// 消すボタン（ゴミ箱の絵）: チェックした郵便があるときだけ押せ、確かめてからまとめて消す（同じ同期の処理で続けて行うので、1 つのアクションバルク。どれかが断られれば、どれも消えない）
function RemoveChecked({ mails, onRemoved }: { mails: readonly Mail[]; onRemoved: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, showToast } = useActions()
  const [asking, setAsking] = useState(false)
  const remove = () => {
    setAsking(false)
    const refused = mails.map(m => perform(MAIL_REMOVE.id, {}, { record: m.id })).find(done => !done.ok)
    if (refused && !refused.ok) {
      showToast({ kind: "warn", message: refusalMessage(catalog, refused, kit.message("Could not remove the mail")) })
      return
    }
    onRemoved()
  }
  return (
    <>
      <Tip text={t("Remove the checked mail")}>
        <IconButton
          label={t("Remove the checked mail")}
          title={undefined}
          disabled={mails.length === 0}
          onClick={() => setAsking(true)}
        >
          {TRASH}
        </IconButton>
      </Tip>
      {asking && (
        <Confirm
          message={t("Remove {count} mail?", { count: mails.length })}
          ok={t("Remove")}
          cancel={t("Cancel")}
          onOk={remove}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}

// 選んだ郵便の送り手の鳥・送り手・届いた時刻・題・本文（マークダウン）と、行き先のボタン（行き先がレコードなら、その種類の開き方で開くボタン 1 つ）。
// 種類が下の行のウィジェットを置いていれば、その横にそれを描く（そのときは、行き先のボタンを主のボタンにしない）
function Reader({ mail, participants }: { mail: Mail; participants: readonly Participant[] }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const shown = shownOf(catalog, mail, t)
  const place = useMatomezuState(useShallow(s => mailPlace(mail, s)))
  const to = place === GONE ? undefined : (place ?? undefined)
  const open = useOpenPlace(mail)
  const kindView = useKindView(MAIL_ACTIONS, mail.mail)
  const Actions = kindView === NO_KIND_VIEW ? undefined : kindView
  const { openDialog } = useActions()
  const writable = useOutboxLetterWritable()
  const bird = mailSenderBird(mail, participants)
  const person = usePersonSender(mail)
  const images = shown?.images ?? []
  return (
    <article className={styles.letter}>
      <p className={styles.sender}>
        {bird && <BirdFaceView bird={bird.bird} palette={bird.palette} size={READER_BIRD} />}
        {person && <AvatarView asset={person.avatar} size={READER_BIRD} />}
        {mail.senderKind === "matomezu" && <MatomezuMark size={READER_BIRD} />}
        <OneLineText className={styles.senderName} text={person?.label ?? mail.from} />
        <time className={styles.sentAt}>{new Date(mail.sentAt).toLocaleString()}</time>
        {person && (
          <span className={own.reply}>
            <ActionButton
              disabled={!writable || !!person.unsendable}
              onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { addressee: person.hostId })}
            >
              {t("Reply")}
            </ActionButton>
          </span>
        )}
      </p>
      <h3 className={styles.subject}>{shown?.title ?? t("Mail")}</h3>
      {shown?.body && <MailBody text={shown.body} of={mail.id} />}
      {images.length > 0 && (
        <div className={own.images}>
          <ImageThumbs images={images} />
          <SaveImages images={images} title={shown?.title ?? t("Mail")} />
        </div>
      )}
      <div className={styles.actions}>
        {place === GONE && <p className={own.gone}>{t("The place is not there")}</p>}
        <div className={own.buttons}>
          {to &&
            (isRecordPlace(to) ? (
              <RecordPlaceButton mail={mail} to={to} primary={!Actions} />
            ) : (
              open.choices.opens.map(c => (
                <ActionButton key={c} primary={!Actions && c === open.choices.primary} onClick={() => open.run(c)}>
                  {t(CHOICE_TITLES[c])}
                </ActionButton>
              ))
            ))}
          {Actions && <Actions mail={mail} />}
        </div>
      </div>
    </article>
  )
}

// 郵便 mail の行き先を開くボタンの並びと、押したボタンで開く関数。起点は、描いているスクリーンと上下に並んでいるブックスクリーンのカレントのステージ（上の行がブックスクリーンでなければ「開く」1 つ）
function useOpenPlace(mail: Mail): { choices: OpenChoices; run: (choice: OpenChoice) => void } {
  const here = useScreenIdHere()
  const start = useMatomezuState(s =>
    here === undefined
      ? NO_STAGE
      : stageAboveLower(
          s.window.screens.map(sc => ({ id: sc.id, currentStage: sc.stages?.current ?? NO_STAGE })),
          s.window.arrangementValue,
          here,
        ),
  )
  const stages = useMatomezuState(s => (start === NO_STAGE ? undefined : screenOfStage(s.window, start)?.stages))
  const read = useReadState()
  const actions = useStoreActions()
  const showPlace = useShowMailPlaceAt()
  const choices = (stages && openChoices(stages, start)) ?? WINDOW_CHOICES
  const run = (choice: OpenChoice) => {
    const to = placeNow(mail, read())
    if (!to || isRecordPlace(to)) return
    if (start !== NO_STAGE && choice === "split") actions.split(start)
    const ws = start === NO_STAGE ? undefined : screenOfStage(read().window, start)?.stages
    // 「開く」は、行き先のブックを窓に出す（下の行に並べていれば、上の行の物をそのブックのブックスクリーンに替えて、替えた物は開いたまま見えなくなる）。ほかは起点のステージの並びに開く
    const target =
      choice === "here" || !ws
        ? here === undefined
          ? actions.showBookStage(to.book)
          : showBookInUpperRow(actions, () => read().window, here, to.book)
        : openStageOf(ws, start, choice)
    if (!target || target === NO_STAGE) return
    showPlace(target, mail)
    if (!mail.visitedAt) actions.perform(MAIL_VISITED.id, {}, { record: mail.id })
  }
  return { choices, run }
}

// 手紙の行の並び（行のアンカーの物を、並びのスクロールで見せる）
function RowsList({ children }: { children: ReactNode }) {
  return (
    <ul ref={useAnchorsScroll(kit.name("mailbox-rows"))} className={styles.rows}>
      {children}
    </ul>
  )
}
