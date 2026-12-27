// 自動判定の断りのダイアログ: だれが何を断られて止まったかと、断ったわけと、続けさせ方を見せる。許すのは AI のプログラムの側で、ここからは許せない。
// 「印を消す」は、しおりと鳥の「!」を消すだけで、AI には何も伝えない。AI が動き出すなどして止まっていなくなったら閉じる。
// 内蔵ブラウザの窓では、AI も画面を読めるので、断られた物とわけを出さない（常駐も渡さない）
import { useEffect, useState } from "react"
import type { DeniedCall } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { useInPane } from "../window-io/hooks"
import { UsualBrowserOnly } from "../window-io/UsualBrowserOnly"
import { useDismissDenial, useParticipants, useReadDeniedCall, useWorkrooms } from "./hooks"
import { PermissionCallView } from "./PermissionCallView"
import styles from "./ToolDeniedDialog.module.css"

export function ToolDeniedDialog({ args, onClose }: DialogProps<{ denial: string }>) {
  const t = useMessages(kit)
  const id = args.denial
  const denial = useMatomezuState(s => s.toolDenials.find(d => d.id === id))
  const read = useReadDeniedCall()
  const inPane = useInPane()
  const dismiss = useDismissDenial()
  const who = useParticipants().find(p => p.id === denial?.participant)
  const room = useWorkrooms().find(r => r.id === who?.workroom)
  const [denied, setDenied] = useState<DeniedCall>()
  const [problem, setProblem] = useState<"none" | "read" | "dismiss">("none")
  const gone = denial === undefined
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  useEffect(() => {
    if (inPane) return
    let live = true
    read(id).then(
      got => {
        if (live && got !== undefined) setDenied(got)
      },
      () => {
        if (live) setProblem("read")
      },
    )
    return () => {
      live = false
    }
  }, [read, id, inPane])
  if (gone) return null
  return (
    <Dialog
      title={t("{name} is stopped: auto mode refused it", { name: room?.name ?? who?.ai ?? "" })}
      width={560}
      onClose={onClose}
    >
      <UsualBrowserOnly />
      {inPane ? null : <h3 className={styles.head}>{t("What was refused")}</h3>}
      {denied === undefined ? null : <PermissionCallView call={denied.call} />}
      {problem === "read" ? <p className={styles.warn}>{t("What was refused could not be read")}</p> : null}
      {denied?.why ? (
        <>
          <h3 className={styles.head}>{t("Why")}</h3>
          <p className={styles.text}>
            <EmojiText text={denied.why} />
          </p>
        </>
      ) : null}
      <h3 className={styles.head}>{t("To let it go on")}</h3>
      <p className={styles.text}>{t("How to let a refused AI go on")}</p>
      {problem === "dismiss" ? <p className={styles.warn}>{t("The mark could not be cleared")}</p> : null}
      <div className={styles.buttons}>
        <ActionButton
          onClick={() => {
            setProblem("none")
            dismiss(id).catch(() => setProblem("dismiss"))
          }}
        >
          {t("Clear the mark")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
