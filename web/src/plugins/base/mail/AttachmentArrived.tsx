// 届いた手紙の郵便添付: 札と［書庫に置く］。置いた写しが書庫に在る間は［開く］と、置いたフォルダの名前。足りないプラグインがあれば、その名前を出してボタンを押せなくする
import { useState } from "react"
import { placeOf } from "../../../core/entries"
import { namingOf, titleOf } from "../../../core/entry-titles"
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useAllowedOn, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { refusalToast } from "../utils/refusal"
import { AttachmentCard } from "./AttachmentCard"
import styles from "./AttachmentCard.module.css"
import type { LetterProps } from "./actions"
import { lackingPlugins, type MailAttachment } from "./attachment"
import { MAIL_ATTACHMENT_PLACE, placedOf } from "./attachment-place"
import { useOpenPlacedCopy, usePluginNames } from "./hooks"

export function AttachmentArrived({
  mail,
  letter,
  attachment,
}: {
  mail: string
  letter: LetterProps
  attachment: MailAttachment
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const names = usePluginNames(attachment)
  const placed = useMatomezuState(s => placedOf(s.folders, letter))
  const lacks = lackingPlugins(catalog, attachment.uses)
  return (
    <AttachmentCard attachment={attachment}>
      {!placed && lacks.missing.length > 0 && (
        <p className={styles.lack}>
          <EmojiText text={t("Missing plugins: {plugins}", { plugins: names(lacks.missing) })} />
        </p>
      )}
      {!placed && lacks.older.length > 0 && (
        <p className={styles.lack}>
          <EmojiText text={t("Update to put it in the library: {plugins}", { plugins: names(lacks.older) })} />
        </p>
      )}
      <div className={styles.place}>
        {placed ? (
          <Placed placed={placed} />
        ) : (
          <PlaceButton mail={mail} usable={lacks.missing.length + lacks.older.length === 0} />
        )}
      </div>
    </AttachmentCard>
  )
}

function PlaceButton({ mail, usable }: { mail: string; usable: boolean }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { perform, showToast } = useActions()
  const [placing, setPlacing] = useState(false) // 常駐が置き終えるまで
  const allowed = useAllowedOn(MAIL_ATTACHMENT_PLACE.id, { mail }).ok
  const place = async () => {
    setPlacing(true)
    const done = perform(MAIL_ATTACHMENT_PLACE.id, { mail })
    const answer = done.ok && "confirmed" in done ? await done.confirmed : done
    setPlacing(false)
    if (!answer.ok) showToast(refusalToast(catalog, answer, kit.message("Could not put it in the library")))
  }
  return (
    <ActionButton primary disabled={!usable || !allowed || placing} onClick={() => void place()}>
      {t("Put in the library")}
    </ActionButton>
  )
}

// 置いた写しを開くボタンと、写しの在るフォルダの名前（動かしたら、動かした先の名前）
function Placed({ placed }: { placed: NonNullable<LetterProps["placed"]> }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const folder = useMatomezuState(s => {
    const holder = placeOf(s.folders, placed.id)?.holder
    return holder && titleOf(s, "folder", holder.id, namingOf(catalog, s.settings))
  })
  const open = useOpenPlacedCopy(placed)
  return (
    <>
      <ActionButton primary onClick={open}>
        {t("Open")}
      </ActionButton>
      {folder && (
        <span className={styles.note}>
          <EmojiText text={t("Put in “{folder}”", { folder })} />
        </span>
      )}
    </>
  )
}
