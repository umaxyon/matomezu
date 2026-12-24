// 郵便添付の札: 物の絵と名前・種類とページの数と大きさ。下の行（一緒に送る物・足りないプラグインなど）と右のボタンは、使う側が渡す
import type { ReactNode } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import { useUiCatalog } from "../../../ui/store-context"
import { useCoreCatalog, useSettings } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { iconOf } from "../library/icons"
import { OneLineText } from "../text/OneLineText"
import { numberText } from "../utils/shown-time"
import styles from "./AttachmentCard.module.css"
import type { MailAttachment } from "./attachment"

const KB = 1024
const MB = KB * KB

// 大きさ（1.2MB・340KB。1KB に足りなければ 1KB）
const sizeText = (bytes: number, lang: string): string =>
  bytes >= MB
    ? `${numberText(Math.round((bytes / MB) * 10) / 10, lang)}MB`
    : `${numberText(Math.max(1, Math.round(bytes / KB)), lang)}KB`

export function AttachmentCard({
  attachment,
  button,
  children,
}: {
  attachment: MailAttachment
  button?: ReactNode
  children?: ReactNode
}) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const ui = useUiCatalog()
  const typeTitle = useTypeTitle()
  const { kind, type, pages, size } = attachment
  const icon = type === undefined ? undefined : (kind === "binder" ? ui.binderTypeIcons : ui.pageTypeIcons).get(type)
  const facts = [
    type === undefined ? t("Book") : typeTitle(type),
    ...(kind === "page" ? [] : [t("{count} pages", { count: pages })]),
    sizeText(size, lang),
  ]
  return (
    <section className={styles.card} aria-label={t("Attachment")}>
      <span className={styles.icon}>{icon ?? iconOf(kind)}</span>
      <div className={styles.what}>
        <OneLineText className={styles.title} text={attachment.title || t("No title")} />
        <Facts of={facts} />
        {children}
      </div>
      {button}
    </section>
  )
}

// 事実の並び（間の点は CSS が描く）
export const Facts = ({ of }: { of: readonly ReactNode[] }) => (
  <span className={styles.facts}>
    {of.map((f, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: 同じ文字の事実が並ぶことがあり、並び替えも状態も無い
      <span key={i}>{f}</span>
    ))}
  </span>
)

// ページのタイプの名前を引く関数（この窓に無いタイプなら id）
export function useTypeTitle(): (type: string) => string {
  const text = useT()
  const catalog = useCoreCatalog()
  return type => {
    const title = catalog.pageTypes.get(type)?.title
    return title === undefined ? type : text(title)
  }
}
