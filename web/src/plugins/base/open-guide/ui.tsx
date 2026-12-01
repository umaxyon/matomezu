// 開き方の案内（ウィジェット open-guide。カードの上の辺をツナギドリが歩く。UI マッピング UNKNOWN_BROWSER_LAYOUT で根に置く）: 常駐は立っているが、このブラウザを知らない（画面 cookie が無い・合わない）ときに、
// 画面を組む代わりに出す。AI に頼むか、ターミナルで matomezu open（Windows で npm から入れたなら matomezu.cmd open）を実行すると、常駐が cookie を渡して新しいタブで開く。この窓はそのまま止まる。
// コピーを押すと、ボタンの字を COPIED_MS の間だけ、書けたか書けなかったかに替える。
// ほかのマシンのブラウザ（HTTPS で開いた窓）には、matomezu open の案内の代わりに、matomezu を動かしているマシンの画面に出た短いコードの欄と［開く］を出す。
// 受けたら窓を読み込み直し（画面 cookie で開く）、違う・切れていれば欄の下にそう出す
import { type FormEvent, useEffect, useState } from "react"

import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { useRedeemCode } from "../host/ui"
import { kit } from "../kit"
import { useReloadWindow } from "../update/hooks"
import { useCopyText, useMatomezuCommand, useWindowTitle } from "../window-io/hooks"
import styles from "./OpenGuide.module.css"

const COPIED_MS = 1500

type Copied = "none" | "done" | "failed"

function OpenGuide() {
  const t = useMessages(kit)
  const { can } = useRedeemCode()
  const title = t("How to open matomezu")
  useWindowTitle(title)
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.perch}>
          <BirdWalk bird="tsunagidori" arrival="fly" awayLabel={title}>
            {style => <span className={birdClass} style={style} aria-hidden />}
          </BirdWalk>
        </div>
        <h1 className={styles.title}>{title}</h1>
        {can ? <CodeEntry /> : <OpenCommand />}
      </section>
    </main>
  )
}

// 短いコードの欄と［開く］（ほかのマシンのブラウザ）
function CodeEntry() {
  const t = useMessages(kit)
  const { redeem } = useRedeemCode()
  const reload = useReloadWindow()
  const [code, setCode] = useState("")
  const [state, setState] = useState<"typing" | "asking" | "wrong" | "failed">("typing")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setState("asking")
    void redeem(code.replace(/\s/g, "")).then(
      ok => (ok ? reload() : setState("wrong")),
      () => setState("failed"),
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
        <input
          className={styles.codeInput}
          value={code}
          onChange={e => setCode(e.target.value)}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          aria-label={t("Code")}
        />
        <button type="submit" className={styles.open} disabled={state === "asking" || code.trim() === ""}>
          {t("Open")}
        </button>
      </form>
      {state === "wrong" && <p className={styles.wrong}>{t("The code is wrong or has expired")}</p>}
      {state === "failed" && <p className={styles.wrong}>{t("Could not reach matomezu")}</p>}
    </>
  )
}

// matomezu open の案内とコピー（このマシンのブラウザ）
function OpenCommand() {
  const t = useMessages(kit)
  const copyText = useCopyText()
  const command = `${useMatomezuCommand()} open`
  const [copied, setCopied] = useState<Copied>("none")
  useEffect(() => {
    if (copied === "none") return
    const timer = setTimeout(() => setCopied("none"), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () =>
    copyText(command).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    )
  return (
    <>
      <p className={styles.how}>{t("Ask your AI to “run {command}”, or run it in a terminal", { command })}</p>
      <div className={styles.terminal}>
        <div className={styles.bar}>
          <span className={styles.dot} />
          <span className={styles.dot} />
          <span className={styles.dot} />
          <button type="button" className={styles.copy} onClick={() => void copy()}>
            {t(COPY_LABELS[copied])}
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

const COPY_LABELS = { none: "Copy", done: "Copied", failed: "Could not copy" } as const

export const OPEN_GUIDE = defineWidget({ id: kit.name("open-guide"), slots: ["root"], view: OpenGuide })
