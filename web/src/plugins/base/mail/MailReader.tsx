// 郵便箱の画面の右の、選んだ郵便の読み物: 送り手の鳥・送り手・届いた時刻・題・本文（マークダウン）・コールアウト・スニペット・添えた画像と［保存］・行き先のボタン（行き先がレコードなら、その種類の開き方で開くボタン 1 つ）。
// 種類が下の行のウィジェットを置いていれば、その横にそれを描く（そのときは、行き先のボタンを主のボタンにしない）。
// 行き先のボタンは、上下に並んでいるブックスクリーンのカレントのステージを起点に「開く／分割で開く／左に開く／右に開く」、並んでいなければ「開く」1 つ（ブックを窓に出す）。開いても閉じない。送信箱のレターは OutboxLetterView。

import { useShallow } from "zustand/react/shallow"
import { screenOfStage } from "../../../core/window"
import { NO_STAGE } from "../../../store/dialogs"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { useActions, useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { CalloutsView } from "../callouts/CalloutsView"
import { ActionButton } from "../dialog-host/FormParts"
import { ImageThumbs } from "../image-attach/ImageThumbs"
import { kit } from "../kit"
import { BirdFaceView } from "../participant/BirdFaceView"
import { AvatarView } from "../settings/AvatarView"
import { SnippetsView } from "../snippets/SnippetsView"
import { OneLineText } from "../text/OneLineText"
import { dateTimeText } from "../utils/shown-time"
import { openInUpperRow, stageAboveLower } from "../window/lower-row"
import { AttachmentArrived } from "./AttachmentArrived"
import { MAIL_LETTER, MAIL_VISITED } from "./actions"
import { usePersonSender } from "./addressees"
import type { MailSenderBird } from "./bookmark-display"
import { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
import { useOutboxLetterWritable, useShowMailPlaceAt } from "./hooks"
import own from "./Mail.module.css"
import { MailBody } from "./MailBody"
import styles from "./MailboxView.module.css"
import { MatomezuMark } from "./MatomezuMark"
import { isRecordPlace, type Mail } from "./mail"
import { type OpenChoice, type OpenChoices, openChoices, openStageOf } from "./open-choices"
import { GONE, mailPlace, openToOf, placeNow } from "./place"
import { RecordPlaceButton } from "./RecordPlaceButton"
import { SaveImages } from "./SaveImages"
import { shownOf } from "./shown"
import { MAIL_ACTIONS } from "./slots"
import { useMailReaderTour } from "./tour-refs"

const READER_BIRD = 18 // 右の郵便の送り手の鳥の大きさ
const CHOICE_TITLES = {
  here: "Open",
  split: "Open in split",
  left: "Open on the left",
  right: "Open on the right",
} as const satisfies Record<OpenChoice, string>
// 上下に並んでいるブックスクリーンが無いときの行き先のボタン（ブックを窓に出す 1 つ）
const WINDOW_CHOICES: OpenChoices = { opens: ["here"], primary: "here" }

// 選んだ郵便の送り手の鳥・送り手・届いた時刻・題・本文（マークダウン）と、行き先のボタン（行き先がレコードなら、その種類の開き方で開くボタン 1 つ）。
// 種類が下の行のウィジェットを置いていれば、その横にそれを描く（そのときは、行き先のボタンを主のボタンにしない）
export function MailReader({ mail, bird }: { mail: Mail; bird: MailSenderBird | null }) {
  const { lang } = useSettings()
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
  const person = usePersonSender(mail)
  const images = shown?.images ?? []
  const letter = mail.mail === MAIL_LETTER.id ? MAIL_LETTER.props.safeParse(mail.props).data : undefined
  const tour = useMailReaderTour(mail.id)
  return (
    <article className={styles.letter}>
      <p ref={tour.sender} className={styles.sender}>
        {bird && <BirdFaceView bird={bird.bird} palette={bird.palette} size={READER_BIRD} />}
        {person && <AvatarView asset={person.avatar} size={READER_BIRD} />}
        {mail.senderKind === "matomezu" && <MatomezuMark size={READER_BIRD} />}
        <OneLineText className={styles.senderName} text={person?.label ?? mail.from} />
        <time className={styles.sentAt}>{dateTimeText(mail.sentAt, lang)}</time>
        {person && (
          <span className={own.reply}>
            <ActionButton
              disabled={!writable || !person.sendable}
              onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, { addressee: person.hostId })}
            >
              {t("Reply")}
            </ActionButton>
          </span>
        )}
      </p>
      <div ref={tour.text} className={own.text}>
        <h3 className={styles.subject}>{shown?.title ?? t("Mail")}</h3>
        {shown?.body && <MailBody text={shown.body} of={mail.id} />}
      </div>
      {shown && shown.callouts.length > 0 && (
        <div className={own.boxes}>
          <CalloutsView callouts={shown.callouts} of={mail.id} onSkin />
        </div>
      )}
      {shown && shown.snippets.length > 0 && (
        <div className={own.boxes}>
          <SnippetsView snippets={shown.snippets} />
        </div>
      )}
      {images.length > 0 && (
        <div className={own.images}>
          <ImageThumbs images={images} />
          <SaveImages images={images} title={shown?.title ?? t("Mail")} />
        </div>
      )}
      {letter?.attachment && (
        <div className={own.images}>
          <AttachmentArrived mail={mail.id} letter={letter} attachment={letter.attachment} />
        </div>
      )}
      <div className={styles.actions}>
        {place === GONE && <p className={own.gone}>{t("The place is not there")}</p>}
        <div ref={tour.buttons} className={own.buttons}>
          {to &&
            (isRecordPlace(to) ? (
              <RecordPlaceButton mail={mail} to={to} primary={!Actions} />
            ) : (
              open.choices.opens.map((c, i) => (
                <ActionButton
                  key={c}
                  ref={i === 0 ? tour.firstOpen : undefined}
                  primary={!Actions && c === open.choices.primary}
                  onClick={() => open.run(c)}
                >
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
    const openTo = openToOf(to, read())
    if (start !== NO_STAGE && choice === "split") actions.split(start)
    const ws = start === NO_STAGE ? undefined : screenOfStage(read().window, start)?.stages
    // 「開く」は、行き先のステージエントリを窓に出す（下の行に並べていれば、上の行の物をそのブックスクリーンに替えて、替えた物は開いたまま見えなくなる）。ほかは起点のステージの並びに開く
    const target =
      choice === "here" || !ws
        ? here === undefined
          ? actions.openToStage(openTo, NO_STAGE)
          : openInUpperRow(actions, () => read().window, here, openTo)
        : openStageOf(ws, start, choice)
    if (!target || target === NO_STAGE) return
    showPlace(target, mail)
    if (!mail.visitedAt) actions.perform(MAIL_VISITED.id, {}, { record: mail.id })
  }
  return { choices, run }
}
