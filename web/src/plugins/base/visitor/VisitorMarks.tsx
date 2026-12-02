// ビジターの窓の印: ブックスクリーンの下の行の右の札と、コントロールセンターの「あなた」の札。利用者の窓では何も描かない（どちらの窓かは土台と base だけが知る）
import type { ReactNode } from "react"
import { isVisitor } from "../../../core/actor"
import { useMessages } from "../../../ui/i18n"
import { useActor } from "../../../ui/store-context"
import { kit } from "../kit"
import styles from "./VisitorMarks.module.css"

function EyeIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={styles.eye}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

// ブックスクリーンの下の行の右の札（ビジターの窓だけ）
export function VisitorChip() {
  const t = useMessages(kit)
  if (!isVisitor(useActor())) return null
  return (
    <span className={styles.chip} data-visitor-chip>
      <EyeIcon size={14} />
      {t("Visitor (view only)")}
    </span>
  )
}

// 「あなた」の札の中身: 利用者の窓なら you（利用者のアバターと名前）、ビジターの窓ならビジターの印
export function YouOrVisitor({ you, nameClass }: { you: ReactNode; nameClass?: string }) {
  const t = useMessages(kit)
  if (!isVisitor(useActor())) return <>{you}</>
  return (
    <>
      <EyeIcon size={32} />
      <span className={nameClass}>{t("Visitor")}</span>
      <span className={styles.note}>{t("View only")}</span>
    </>
  )
}
