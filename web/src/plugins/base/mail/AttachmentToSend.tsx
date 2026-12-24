// 書くダイアログの郵便添付の札: 一緒に送る物・送らない物・相手に無いプラグインの行と、外す ×
import { useMessages } from "../../../ui/i18n"
import { NO_HOST_PEERS, PEER_UNKNOWN, useHostPeers } from "../host/hooks"
import { kit } from "../kit"
import { AttachmentCard, Facts, useTypeTitle } from "./AttachmentCard"
import styles from "./AttachmentCard.module.css"
import { type MailAttachment, usedPlugins } from "./attachment"
import { usePluginNames } from "./hooks"

const NAMED_MAX = 5 // 名前を並べる数（多ければ、残りは数で書く）

export function AttachmentToSend({
  attachment,
  addressee,
  onRemove,
}: {
  attachment: MailAttachment
  addressee: string | undefined
  onRemove: () => void
}) {
  const t = useMessages(kit)
  const typeTitle = useTypeTitle()
  const lacking = useLackingAt(addressee, attachment)
  const names = usePluginNames(attachment)
  const together = attachment.together ?? []
  const sent = [
    ...together.slice(0, NAMED_MAX).map(e => t("{type} “{title}”", { type: typeTitle(e.type), title: e.title })),
    ...(together.length > NAMED_MAX ? [t("{count} more", { count: together.length - NAMED_MAX })] : []),
    ...(attachment.images > 0 ? [t("{count} images", { count: attachment.images })] : []),
  ]
  return (
    <AttachmentCard
      attachment={attachment}
      button={
        <button type="button" className={styles.remove} aria-label={t("Remove the attachment")} onClick={onRemove}>
          ×
        </button>
      }
    >
      {sent.length > 0 && (
        <p className={styles.note}>
          {t("Sent together:")} <Facts of={sent} />
        </p>
      )}
      <p className={styles.note}>{t("Not sent: notes, and what links to tickets and so on lead to")}</p>
      {lacking.length > 0 && (
        <p className={styles.lack}>
          {t("Plugins that host does not have: {plugins} (it cannot be put in the library until they are installed)", {
            plugins: names(lacking),
          })}
        </p>
      )}
    </AttachmentCard>
  )
}

// 受け手のホストに無いと分かっているプラグイン（様子を知らないホストなら空）
function useLackingAt(hostId: string | undefined, attachment: MailAttachment): readonly string[] {
  const peers = useHostPeers()
  const live = peers === NO_HOST_PEERS ? undefined : peers.paired.find(p => p.hostId === hostId)
  if (!live || live.enabledPlugins === PEER_UNKNOWN) return []
  const has = new Set(live.enabledPlugins.map(p => p.id))
  return usedPlugins(attachment.uses).filter(id => !has.has(id))
}
