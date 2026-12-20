// チュートリアルのツアーの場面の絵（列挙 tour-picture の値に結ぶ）: 画面をまねた小さな枠の並び。文は利用者の言語で出す。押す所は縁を濃くする
import { Fragment, type ReactNode } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { BirdFaceView } from "../../base/ui"
import { kit } from "../kit"
import { ANSWER_PICTURE, ASK_PICTURE, ASSIGN_PICTURE, CHECK_PICTURE, END_PICTURE } from "."
import styles from "./Tutorial.module.css"

const PRACTICE_BIRD = "@matomezu/base:tsunagidori"

// 題 title と中身の枠
function Frame({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className={styles.frame}>
      {title !== undefined && <b>{title}</b>}
      {children}
    </div>
  )
}

// 枠の中のカード（pick は、押す所）
const Card = ({ pick = false, children }: { pick?: boolean; children: ReactNode }) => (
  <div className={styles.card} data-pick={pick || undefined}>
    {children}
  </div>
)

const Button = ({ children }: { children: ReactNode }) => <span className={styles.button}>{children}</span>

// 枠を矢印でつないで並べる絵（alt は絵の名前）
function Flow({ alt, frames }: { alt: string; frames: readonly ReactNode[] }) {
  return (
    <div className={styles.flow} role="img" aria-label={alt}>
      {frames.map((frame, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 並びの変わらない絵
        <Fragment key={i}>
          {i > 0 && <span className={styles.arrow}>→</span>}
          {frame}
        </Fragment>
      ))}
    </div>
  )
}

const Bird = () => <BirdFaceView bird={PRACTICE_BIRD} size={16} />

function TicketCard({ pick, bird = false }: { pick?: boolean; bird?: boolean }) {
  const t = useMessages(kit)
  return (
    <Card pick={pick ?? false}>
      <span className={styles.line}>
        <b>T-1</b>
        {bird && <Bird />}
      </span>
      {t("Practice ticket")}
    </Card>
  )
}

function MailCard({ title }: { title: string }) {
  const t = useMessages(kit)
  return (
    <Card pick>
      {title}
      <span className={styles.from}>{t("Tutorial picture: from AI")}</span>
    </Card>
  )
}

function AskPicture() {
  const t = useMessages(kit)
  return (
    <div className={styles.ways} role="img" aria-label={t("Tutorial picture: ask")}>
      <div className={styles.way}>
        <div className={styles.terminal}>&gt; {t("Tutorial picture: typed")}</div>
        <b>{t("Tutorial picture: by program")}</b>
      </div>
      <div className={styles.way}>
        <Frame>
          <span className={styles.add}>＋ {t("ticket")}</span>
          <Card>
            <span className={styles.line}>
              <Bird /> {t("Practice request")}
            </span>
            <Button>{t("Tutorial picture: send")}</Button>
          </Card>
        </Frame>
        <b>{t("Tutorial picture: by button")}</b>
      </div>
    </div>
  )
}

function AssignPicture() {
  const t = useMessages(kit)
  return (
    <Flow
      alt={t("Tutorial picture: assign")}
      frames={[
        <Frame key="from" title={t("template lane todo")}>
          <TicketCard pick />
        </Frame>,
        <Frame key="hand" title={t("Tutorial picture: choose AI")}>
          <Button>{t("Tutorial picture: by admin")}</Button>
          <span className={styles.from}>{t("Tutorial picture: or")}</span>
          <Card>
            <span className={styles.line}>
              <Bird /> {t("Tutorial picture: practice AI")}
            </span>
          </Card>
          <Button>{t("Assign")}</Button>
        </Frame>,
        <Frame key="to" title={t("template lane doing")}>
          <TicketCard bird />
        </Frame>,
      ]}
    />
  )
}

function AnswerPicture() {
  const t = useMessages(kit)
  return (
    <Flow
      alt={t("Tutorial picture: answer")}
      frames={[
        <Frame key="mail" title={t("Tutorial picture: mailbox")}>
          <MailCard title={t("Tutorial picture: question mail")} />
        </Frame>,
        <Frame key="question" title={t("Tutorial picture: question")}>
          <Card pick>○ {t("Tutorial picture: online")}</Card>
          <Card>○ {t("Tutorial picture: room")}</Card>
        </Frame>,
        <Frame key="submit" title={t("Tutorial picture: check answer")}>
          <Card>{t("Tutorial picture: online")}</Card>
          <Button>{t("Tutorial picture: submit")}</Button>
        </Frame>,
      ]}
    />
  )
}

function CheckPicture() {
  const t = useMessages(kit)
  return (
    <Flow
      alt={t("Tutorial picture: check")}
      frames={[
        <Frame key="mail" title={t("Tutorial picture: mailbox")}>
          <MailCard title={t("Tutorial picture: ready mail")} />
        </Frame>,
        <Frame key="report">
          {t("Tutorial picture: report")}
          <Button>{t("Tutorial picture: close OK")}</Button>
        </Frame>,
        <Frame key="done" title={t("template lane done")}>
          <TicketCard />
        </Frame>,
      ]}
    />
  )
}

function EndPicture() {
  const t = useMessages(kit)
  return (
    <Flow
      alt={t("Tutorial picture: end")}
      frames={[
        <Frame key="ask" title={t("Tutorial picture: end ask")}>
          <Card>{t("Tutorial picture: end ask text")}</Card>
        </Frame>,
        <Frame key="assign" title={t("Tutorial picture: end assign")}>
          <Card>{t("Tutorial picture: end assign text")}</Card>
        </Frame>,
        <Frame key="answer" title={t("Tutorial picture: end answer")}>
          <Card>{t("Tutorial picture: end answer text")}</Card>
        </Frame>,
      ]}
    />
  )
}

export const TUTORIAL_PICTURES = {
  [ASK_PICTURE.id]: <AskPicture />,
  [ASSIGN_PICTURE.id]: <AssignPicture />,
  [ANSWER_PICTURE.id]: <AnswerPicture />,
  [CHECK_PICTURE.id]: <CheckPicture />,
  [END_PICTURE.id]: <EndPicture />,
}
