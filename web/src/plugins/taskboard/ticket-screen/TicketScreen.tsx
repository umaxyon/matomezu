// チケットスクリーン: コントロールセンターの画面の上に全体を覆って重なる（スクリーンの重ね場所が右から滑り込ませる）。左にチケットの枠（番号・タグ・名前・起票日時と最終更新・担当・ストーリー・優先度・ナレッジ・履歴）、
// 幅800px未満では左だけを見せ、ナレッジや履歴から右を開いて帯から左へ戻る。広いときは初めから右に本文（マークダウン）のプレビューを出し、4 つの並べ方（編集・縦分割・横分割・プレビュー）を切り替える。本文の最大化で、左の枠は戻るボタンだけに畳む。
// 履歴のアンサーシート（ワーカーブックのクエスチョン）の吹き出しを押すと、そのクエスチョンの枠が右の領域の上に重なる。名前・本文・優先度は直したそばから反映する（本文は打つたびに送り、変換中は送らない）。
// ロック中のチケットは薄くして直せなくし、帯のロックで掛け外しする。完了のチケットは、帯のロックの左の削除のボタンで消せる（TicketRemove）。直している間（名前の入力か本文の編集にフォーカスがある間）は、チケットに編集ロックを掛ける。画面の状態は、開いているチケットが替われば初めに戻る
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { NO_RECORD, NO_STATE } from "../../../plugin-api"
import {
  useActions,
  useAllowedOn,
  useBookById,
  useMessages,
  usePluginState,
  useRecord,
  useRecords,
  useResetPluginState,
  useScreen,
  useSettings,
  useUpdatePluginState,
  useWholeRecord,
} from "../../../plugin-api/ui"
import { type AnswerSheet, askedPages, dateTimeText, isAnswerReceipt, NO_ASKED_PAGES, NO_WORKER_BOOK } from "../../base"
import {
  AskedAnswers,
  BookIcon,
  HiddenPaneScope,
  joinRefs,
  LockToggle,
  ReceiptAnswers,
  useAnchorRef,
  useAnchorsScroll,
  useRecordEditLock,
  useResize,
  useSheetQuestions,
  useShowBook,
  useWorkerBook,
  useWorkerBookAsks,
  WorkerBookPages,
} from "../../base/ui"
import { useWorkingOn } from "../current-ticket/useCurrentTickets"
import { BodyIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { SectionHead } from "../SectionHead"
import { STORY } from "../story"
import { storiesOf } from "../story/shown"
import { PRIORITIES, TICKET, type Ticket, VOLUMES } from "../ticket"
import { TICKET_LOCK, TICKET_UNLOCK, TICKET_UPDATE } from "../ticket/actions"
import { assigneesOf } from "../ticket/assignees"
import { ticketLabelWithStory } from "../ticket/story-label"
import { tagsOf } from "../ticket/tags"
import { HISTORY } from "../ticket-history"
import { useTicketTour } from "../tour/ticket-refs"
import { knowledgePatch, SHEET_TO_OPEN, TICKET_SCREEN, TICKET_SCREEN_STATE, type TicketScreenState, viewOf } from "."
import { AssigneeBirds } from "./AssigneeBirds"
import { BackBar, TicketBack } from "./BackBar"
import { OpenChoiceHost } from "./OpenChoice"
import { StoryPicker } from "./StoryPicker"
import { sheetBubbles, timelineOf } from "./sheets"
import { TagPicker } from "./TagPicker"
import { Fact, StepSlider, TicketNameField } from "./TicketFacts"
import { TicketHistoryTimeline } from "./TicketHistoryTimeline"
import { TicketRemoveButton } from "./TicketRemove"
import styles from "./TicketScreen.module.css"
import { AnswerSheetSide, BodyPanes, Side } from "./TicketSide"
import { useBodyUpdateLine } from "./useBodyUpdateLine"
import { useWorkroomNames } from "./useWorkroomNames"
import { historyRows, laneNamesOf } from "./view"

export function TicketScreen() {
  const t = useMessages(kit)
  const id = useScreen(TICKET_SCREEN).props.ticket
  const ticket = useRecord(TICKET.id, id)
  if (ticket === NO_RECORD)
    return (
      <section className={styles.screen} aria-label={t("ticket screen")}>
        <div className={`${styles.ticket} ${styles.alone}`}>
          <div className={styles.band}>
            <BackBar />
          </div>
          <p className={styles.empty}>{t("The ticket is not there")}</p>
        </div>
      </section>
    )
  return <TicketBody key={ticket.id} ticket={ticket} />
}

// あるチケット ticket の画面
function TicketBody({ ticket }: { ticket: Ticket }) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const id = ticket.id
  // 完了のチケットの本文は、開いてから届く
  const whole = useWholeRecord(TICKET.id, id)
  const project = useRecord(PROJECT.id, ticket.project)
  const lines = useRecords(HISTORY.id, { where: [{ key: "ticket", eq: ticket.id }] })
  const { workrooms, workroomNames, birdOf } = useWorkroomNames()
  const { perform, holdContents } = useActions()
  // 画面の状態は、開いたスクリーン 1 枚ごと（閉じると消えるので、開くたびに初めに戻る）
  const now = usePluginState(kit, TICKET_SCREEN_STATE)
  const update = useUpdatePluginState(kit, TICKET_SCREEN_STATE)
  const view = viewOf(now, id)
  const set = (patch: Partial<TicketScreenState>) => update(cur => ({ ...viewOf(cur, id), ...patch }))
  // 左が450px固定なので、右に約330px残せる幅から左右に並べる。
  // 選択済みの本文を押しても開けるように、選択と狭いときに見せる側は別に持つ。
  const root = useRef<HTMLElement>(null)
  const [single, setSingle] = useState(false)
  useResize(root, ({ w }) => setSingle(w < 800))
  const [readingRequested, setReading] = useState(false)
  const folded = !single && view.maximized
  const back = single ? (
    <TicketBack
      onBack={() => {
        setReading(false)
        if (view.maximized) set({ maximized: false })
      }}
    />
  ) : null
  // ワークルームの枠の吹き出しから頼まれたクエスチョンが、このチケットの物なら、右に出して頼みを消す
  const toOpen = usePluginState(kit, SHEET_TO_OPEN)
  const clearToOpen = useResetPluginState(kit, SHEET_TO_OPEN)
  const askedSheet = toOpen !== NO_STATE && toOpen.ticket === id ? toOpen.sheet : undefined
  useEffect(() => {
    if (askedSheet === undefined) return
    update(cur => ({ ...viewOf(cur, id), sheet: askedSheet }))
    setReading(true)
    clearToOpen()
  }, [askedSheet, id, update, clearToOpen])
  const [editing, setEditing] = useState(false) // 名前の入力か本文の編集にフォーカスがある間
  useRecordEditLock(TICKET.id, editing ? [id] : [])
  const tour = useTicketTour(id)
  const tourWhole = tour?.whole
  const screenRef = useCallback(
    (el: HTMLElement | null) => {
      root.current = el
      return tourWhole?.(el)
    },
    [tourWhole],
  )
  const allowed = useAllowedOn(TICKET_UPDATE.id, {}, { record: id })
  const locked = ticket.locked === true
  const canEdit = allowed.ok && !locked
  // ビジターの窓では、ロックの切り替えを出さない
  const locking = useAllowedOn(TICKET_LOCK.id, {}, { record: id })
  const lockHidden = !locking.ok && locking.hidden
  const markBodyEdited = useBodyUpdateLine(id)
  const working = useWorkingOn(ticket)
  // このチケットのワーカーブック（ページが在るときだけ「作業ブック」を押せる）
  const workKey = useMemo(() => ({ subject: TICKET.id, id }), [id])
  const found = useWorkerBook(workKey)
  const workPages = found === NO_WORKER_BOOK ? [] : found.pages
  // ワーカーブックのクエスチョンのアンサーシートとアンサー控え
  const { sheets, receipts } = useWorkerBookAsks(workKey)
  // シートが在れば、描いている間はワーカーブックの中身を持つ（右の枠にシートの問いを描くのに使う。アンサー控えの問いは控えの写しから描く）
  const heldBook = sheets.length > 0 && found !== NO_WORKER_BOOK ? found.book : NO_WORKER_BOOK
  useEffect(() => (heldBook === NO_WORKER_BOOK ? undefined : holdContents([heldBook])), [heldBook, holdContents])
  const shower = useShowBook()

  const edit = (patch: {
    name?: string
    body?: string
    priority?: (typeof PRIORITIES)[number]
    volume?: (typeof VOLUMES)[number]
    tags?: string[]
    story?: string
  }) => perform(TICKET_UPDATE.id, patch, { record: id })
  const stories = storiesOf(useRecords(STORY.id, { where: [{ key: "project", eq: ticket.project }] }), ticket.project)
  const tags = project !== NO_RECORD ? tagsOf(project, ticket) : []
  const tagChoices =
    project !== NO_RECORD ? project.tags.filter(tag => tag.enabled && !ticket.tags.includes(tag.id)) : []
  const rows = historyRows(ticket, lines)
  const laneNames = laneNamesOf(project !== NO_RECORD ? [project] : [])
  const asks = useMemo(() => [...sheets, ...receipts], [sheets, receipts])
  const questions = useSheetQuestions(asks)
  const bubbles = useMemo(
    () => sheetBubbles(sheets, receipts, questions).filter(b => b.ticket === id),
    [sheets, receipts, questions, id],
  )
  const shown = bubbles.find(b => b.sheet.id === view.sheet)
  // 開いていた作業ブックがなくなっても、狭い画面で戻る手段を失わないようにする
  const reading = readingRequested && (shown !== undefined || view.side === "body" || found !== NO_WORKER_BOOK)
  // ナレッジのボタン: 右を本文か作業ブックにし、重ねて開いていたクエスチョンは引っ込める（右が替わるときは最大化も解く）
  const toSide = (side: TicketScreenState["side"]) => {
    setReading(true)
    const patch = knowledgePatch(view, side)
    if (patch) set(patch)
  }
  const assignees = assigneesOf(ticket, workrooms)
  return (
    <OpenChoiceHost>
      <section
        ref={screenRef}
        className={styles.screen}
        data-single={single || undefined}
        aria-label={t("ticket screen")}
      >
        <div
          className={styles.ticket}
          hidden={single && reading}
          inert={single && reading}
          onFocusCapture={() => setReading(false)}
          onPointerDownCapture={() => setReading(false)}
          data-folded={folded}
          data-locked={locked}
        >
          <div className={styles.band}>
            <BackBar folded={folded} />
            {!lockHidden && (
              <span ref={tour?.lock} className={styles.bandEnd}>
                <TicketRemoveButton
                  ticket={ticket}
                  project={project}
                  label={`${ticketLabelWithStory(ticket, project !== NO_RECORD ? project : undefined, stories)} ${ticket.name}`}
                />
                <LockToggle
                  locked={locked}
                  label={locked ? t("Unlock the ticket") : t("Lock the ticket")}
                  onChange={next => perform(next ? TICKET_LOCK.id : TICKET_UNLOCK.id, {}, { record: id })}
                />
              </span>
            )}
          </div>
          <HiddenPaneScope shown={!folded && !(single && reading)}>
            <ContentBox folded={folded}>
              <TicketHead ticket={id}>
                <span className={styles.numbered}>
                  <span ref={tour?.number} className={styles.id}>
                    {ticketLabelWithStory(ticket, project !== NO_RECORD ? project : undefined, stories)}
                  </span>
                  <span ref={tour?.tags} className={styles.tagsPlace}>
                    <TagPicker
                      tags={tags}
                      choices={tagChoices}
                      canEdit={canEdit}
                      onChange={next => edit({ tags: next })}
                    />
                  </span>
                </span>
              </TicketHead>
              <TicketNameField
                name={ticket.name}
                canEdit={canEdit}
                onEditing={setEditing}
                onRename={name => edit({ name })}
              />
              <div className={styles.dates}>
                <Fact name={t("Filed at")}>{dateTimeText(ticket.createdAt, lang)}</Fact>
                <Fact name={t("Last changed")}>{dateTimeText(ticket.updatedAt, lang)}</Fact>
              </div>
              <div ref={tour?.assignees} className={styles.assignees}>
                <span className={styles.factName}>{t("Assignees")}</span>
                <span className={styles.assigneeList}>
                  {assignees.length > 0 ? <AssigneeBirds workrooms={assignees} working={working} /> : t("No assignees")}
                </span>
              </div>
              {project !== NO_RECORD ? (
                <StoryPicker
                  ticket={ticket}
                  project={project}
                  stories={stories}
                  placeRef={tour?.story}
                  canEdit={canEdit}
                  onChange={story => edit({ story })}
                />
              ) : null}
              <div ref={tour?.steps} className={styles.steps}>
                <StepSlider
                  title={t("Priority")}
                  steps={PRIORITIES}
                  value={ticket.priority}
                  nameOf={p => t(`priority ${p}`)}
                  canEdit={canEdit}
                  onChange={priority => edit({ priority })}
                />
                <StepSlider
                  title={t("Volume")}
                  steps={VOLUMES}
                  value={ticket.volume}
                  nameOf={v => t(`volume ${v}`)}
                  canEdit={canEdit}
                  onChange={volume => edit({ volume })}
                />
              </div>
              <SectionHead>{t("Knowledge")}</SectionHead>
              <div className={styles.knowledge}>
                <button
                  type="button"
                  className={styles.item}
                  aria-pressed={view.side === "body" && shown === undefined}
                  onClick={() => toSide("body")}
                >
                  <span className={styles.itemIcon}>
                    <BodyIcon />
                  </span>
                  <span className={styles.itemName}>{t("Body")}</span>
                </button>
                <button
                  type="button"
                  className={styles.item}
                  aria-pressed={view.side === "work-book" && shown === undefined}
                  disabled={found === NO_WORKER_BOOK || workPages.length === 0}
                  data-work-book
                  ref={tour?.workBook}
                  // クリックで右を本文から一覧に替え、ダブルクリックで全画面で開く（最初のページ）
                  onClick={e => {
                    if (found === NO_WORKER_BOOK) return
                    if (e.detail <= 1) toSide("work-book")
                    else if (e.detail === 2) shower.full(found.book, workPages[0])
                  }}
                >
                  <span className={styles.itemIcon}>
                    <BookIcon />
                  </span>
                  <span className={styles.itemName}>{t("Work book")}</span>
                </button>
              </div>
              <SectionHead>{t("History")}</SectionHead>
              <HistoryBox landmark={tour?.history}>
                <TicketHistoryTimeline
                  ticket={id}
                  entries={timelineOf(rows, bubbles)}
                  openSheet={view.sheet}
                  onOpenSheet={sheet => {
                    setReading(true)
                    set({ sheet })
                  }}
                  workroomNames={workroomNames}
                  laneNames={laneNames}
                  birdOf={birdOf}
                />
              </HistoryBox>
            </ContentBox>
          </HiddenPaneScope>
        </div>
        <div
          ref={tour?.body}
          className={styles.right}
          hidden={single && !reading}
          inert={single && !reading}
          onFocusCapture={() => setReading(true)}
          onPointerDownCapture={() => setReading(true)}
        >
          <HiddenPaneScope shown={!single || reading}>
            <Side open={view.side === "body"} covered={shown !== undefined} title={t("Body")}>
              <BodyPanes
                back={back}
                ticket={id}
                record={whole}
                mode={view.mode}
                maximized={view.maximized}
                canEdit={canEdit}
                onMode={mode => set({ mode })}
                onMaximize={() => set({ maximized: !view.maximized })}
                onEditing={setEditing}
                onBody={body => {
                  if (edit({ body }).ok) markBodyEdited()
                }}
              />
            </Side>
            <Side
              open={view.side === "work-book" && found !== NO_WORKER_BOOK}
              covered={shown !== undefined}
              title={t("Work book")}
            >
              <div className={styles.band}>
                {back}
                <span className={styles.bandTitle}>{t("Work book")}</span>
              </div>
              {found !== NO_WORKER_BOOK ? <WorkerBookPages found={found} keepHere /> : null}
            </Side>
            <Side open={shown !== undefined} title={t("Question")} className={styles.question}>
              {shown ? (
                <ShownQuestion
                  back={back}
                  bubble={shown}
                  by={birdOf(shown.sheet.workroom)}
                  onClose={() => set({ sheet: undefined })}
                />
              ) : null}
            </Side>
          </HiddenPaneScope>
        </div>
      </section>
    </OpenChoiceHost>
  )
}

// 左の枠の中身のスクロールする箱（中の物の伝言や印を、スクロールで見えている所だけに出す）。本文の最大化で畳んでいる間（folded）は、操作を受けない
function ContentBox({ folded, children }: { folded: boolean; children: ReactNode }) {
  return (
    <div ref={useAnchorsScroll(kit.name("ticket-content"))} className={styles.content} inert={folded}>
      {children}
    </div>
  )
}

// 頭の行（番号とタグ）: チケット ticket それ自身のアンカー（鳥ツールで押すと、伝言はチケットに付く）
function TicketHead({ ticket, children }: { ticket: string; children: ReactNode }) {
  const anchor = useAnchorRef()
  return (
    <div className={styles.head} ref={anchor(ticket, { subject: TICKET.id, id: ticket })}>
      {children}
    </div>
  )
}

// 履歴のスクロールする箱。landmark は、使い方のツアーが指す所の ref
function HistoryBox({
  landmark,
  children,
}: {
  landmark: ((el: HTMLDivElement | null) => void) | undefined
  children: ReactNode
}) {
  const scroll = useAnchorsScroll(kit.name("ticket-history"))
  const ref = useMemo(() => joinRefs<HTMLDivElement>(scroll, ...(landmark ? [landmark] : [])), [scroll, landmark])
  return (
    <div ref={ref} className={styles.historyScroll}>
      {children}
    </div>
  )
}

type ShownQuestionProps = Omit<Parameters<typeof AnswerSheetSide>[0], "firstPage" | "children">

// 右に出したクエスチョン: 問いのページは、シートならワーカーブックから、控えなら控えの写しから
function ShownQuestion({ bubble, ...rest }: ShownQuestionProps) {
  const { sheet } = bubble
  if (!isAnswerReceipt(sheet)) return <ShownSheet bubble={bubble} sheet={sheet} {...rest} />
  return (
    <AnswerSheetSide bubble={bubble} firstPage={undefined} {...rest}>
      <ReceiptAnswers receipt={sheet.id} />
    </AnswerSheetSide>
  )
}

// アンサーシート sheet の問い（ブックを読めなければ、戻るボタンの帯だけ）
function ShownSheet({ sheet, ...rest }: ShownQuestionProps & { sheet: AnswerSheet }) {
  const pages = askedPages(sheet, useBookById(sheet.book))
  if (pages === NO_ASKED_PAGES) return rest.back ? <div className={styles.band}>{rest.back}</div> : null
  return (
    <AnswerSheetSide firstPage={pages[0]?.id} {...rest}>
      <AskedAnswers pages={pages} answers={sheet.answers} />
    </AnswerSheetSide>
  )
}
