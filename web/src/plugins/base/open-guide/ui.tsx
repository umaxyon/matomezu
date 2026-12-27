// 開き方の案内（ウィジェット open-guide。カードの上の辺をツナギドリが歩く。UI マッピング UNKNOWN_BROWSER_LAYOUT で根に置く）: 常駐は立っているが、このブラウザを知らない（画面 cookie が無い・合わない）ときに、
// 画面を組む代わりに出す。AI に頼むか、ターミナルで matomezu open（Windows で npm から入れたなら matomezu.cmd open）を実行すると、常駐が cookie を渡して新しいタブで開く。この窓はそのまま止まる。
// コピーを押すと、ボタンの字を少しの間だけ、書けたか書けなかったかに替える。
// ほかのマシンのブラウザ（HTTPS で開いた窓）には、matomezu open の案内の代わりに、matomezu を動かしているマシンの画面に出た画面コードを入れる所と［開く］を出す。
// 受けたら窓を読み込み直し（画面 cookie で開く）、違う・切れていれば入れる所の下にそう出す
// 同じカードで、ビジターの窓が多すぎるときの案内（ウィジェット too-many-windows。UI マッピング TOO_MANY_WINDOWS_LAYOUT で根に置く）と、
// 内蔵ブラウザの窓の案内（ウィジェット pane-guide。UI マッピング PANE_GUIDE_LAYOUT で根に置く）も出す
import { type FormEvent, type ReactNode, useState } from "react"

import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { BIRD_KIND_TSUNAGIDORI } from "../birds"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { useRedeemCode } from "../host/hooks"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { useReloadWindow } from "../update/hooks"
import { CopyButton } from "../window-io/CopyButton"
import { useCopied, useMatomezuCommand, useWindowTitle } from "../window-io/hooks"
import styles from "./OpenGuide.module.css"

function OpenGuide() {
  const t = useMessages(kit)
  const { can } = useRedeemCode()
  return <GuideCard title={t("How to open matomezu")}>{can ? <CodeEntry /> : <OpenCommand />}</GuideCard>
}

// 同じブラウザのビジターの窓が多すぎるときの案内（ウィジェット too-many-windows。ほかの窓が閉じれば、画面の入口がこの窓に開く）
function TooManyWindows() {
  const t = useMessages(kit)
  return (
    <GuideCard title={t("Too many windows are open")}>
      <p className={styles.how}>{t("Close another window in this browser, and matomezu opens here")}</p>
    </GuideCard>
  )
}

// 内蔵ブラウザの窓を、AI が開いたと分からないときの案内（ウィジェット pane-guide）: AI に頼む言葉と［コピー］
function PaneGuide() {
  const t = useMessages(kit)
  const words = t("open matomezu beside the chat")
  return (
    <GuideCard title={t("How to open matomezu beside the chat")}>
      <p className={styles.how}>{t("Ask the AI like this")}</p>
      <div className={styles.words}>
        <span>{t("“{words}”", { words })}</span>
        <CopyButton text={words} />
      </div>
    </GuideCard>
  )
}

// 画面を組む代わりに出すカード（題と中身。窓の題も title にする）
function GuideCard({ title, children }: { title: string; children: ReactNode }) {
  useWindowTitle(title)
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.perch}>
          <BirdWalk bird={BIRD_KIND_TSUNAGIDORI.id} arrival="fly" awayLabel={title}>
            {style => <span className={birdClass} style={style} aria-hidden />}
          </BirdWalk>
        </div>
        <h1 className={styles.title}>{title}</h1>
        {children}
      </section>
    </main>
  )
}

// 画面コードを入れる所と［開く］（ほかのマシンのブラウザ）
function CodeEntry() {
  const t = useMessages(kit)
  const { redeem } = useRedeemCode()
  const reload = useReloadWindow()
  const [code, setCode] = useState("")
  const [step, setStep] = useState<"typing" | "asking" | "wrong" | "failed">("typing")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setStep("asking")
    void redeem(code.replace(/\s/g, "")).then(
      ok => (ok ? reload() : setStep("wrong")),
      () => setStep("failed"),
    )
  }
  return (
    <>
      <p className={styles.how}>
        {t(
          "Type the code shown on the screen of the machine running matomezu (Settings › Network › Open on another machine)",
        )}
      </p>
      <form className={styles.code} onSubmit={submit}>
        <TextField
          className={styles.codeInput}
          value={code}
          onChange={e => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          aria-label={t("Code")}
        />
        <button type="submit" className={styles.open} disabled={step === "asking" || code.trim() === ""}>
          {t("Open")}
        </button>
      </form>
      {step === "wrong" && <p className={styles.wrong}>{t("The code is wrong or has expired")}</p>}
      {step === "failed" && <p className={styles.wrong}>{t("Could not reach matomezu")}</p>}
    </>
  )
}

// matomezu open の案内とコピー（このマシンのブラウザ）
function OpenCommand() {
  const t = useMessages(kit)
  const { label: copyLabel, copy } = useCopied()
  const command = `${useMatomezuCommand()} open`
  return (
    <>
      <p className={styles.how}>{t("Ask your AI to “run {command}”, or run it in a terminal", { command })}</p>
      <div className={styles.terminal}>
        <div className={styles.bar}>
          <span className={styles.dot} />
          <span className={styles.dot} />
          <span className={styles.dot} />
          <button type="button" className={styles.copy} onClick={() => copy(command)}>
            {copyLabel}
          </button>
        </div>
        <div className={styles.line}>
          <span className={styles.prompt}>$</span> {command}
          <span className={styles.cursor} />
        </div>
      </div>
    </>
  )
}

export const OPEN_GUIDE = defineWidget({ id: kit.name("open-guide"), slots: ["root"], view: OpenGuide })
export const PANE_GUIDE = defineWidget({ id: kit.name("pane-guide"), slots: ["root"], view: PaneGuide })
export const TOO_MANY_WINDOWS = defineWidget({
  id: kit.name("too-many-windows"),
  slots: ["root"],
  view: TooManyWindows,
})
