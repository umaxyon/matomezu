// 参加者リストの鳥を押したときの、鳥の配色を変えるダイアログ: 選んでいる配色で塗った鳥と、その下にワークルームの名前、配色の並びと、キャンセル・OK。
// 見本を押すと鳥だけが塗り変わり、OK で鳥の配色を書く。ワークルームが無くなれば、すぐ閉じる
import { useEffect, useId, useState } from "react"
import type { DialogProps } from "../../../plugin-api/ui"
import { useMessages } from "../../../plugin-api/ui"
import {
  ActionButton,
  BirdFaceView,
  BirdPalettePicks,
  Dialog,
  EmojiText,
  Form,
  useWorkroomActions,
  useWorkroomRows,
} from "../../base/ui"
import { kit } from "../kit"
import styles from "./WorkroomPaletteDialog.module.css"

const FACE = 72

export function WorkroomPaletteDialog({ args, onClose }: DialogProps<{ workroom: string }>) {
  const t = useMessages(kit)
  const form = useId()
  const rooms = useWorkroomActions()
  const row = useWorkroomRows().find(r => r.room.id === args.workroom)
  // 選んだ配色（まだ選んでいなければ、ワークルームの今の配色）
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const gone = !row
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (gone) return null
  const palette = picked ?? row.room.palette
  const submit = () => {
    onClose()
    if (picked !== undefined && picked !== row.room.palette) rooms.setPalette(row.room.id, picked)
  }
  return (
    <Dialog title={t("Bird palette of {name}", { name: row.room.name })} headless onClose={onClose}>
      <Form id={form} ready onSubmit={submit}>
        <div className={styles.face}>
          <BirdFaceView bird={row.room.bird} {...(palette ? { palette } : {})} size={FACE} />
          <span className={styles.name}>
            <EmojiText text={row.room.name} />
          </span>
        </div>
        <BirdPalettePicks bird={row.room.bird} palette={palette} onPick={setPicked} />
      </Form>
      <div className={styles.buttons}>
        <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
        <ActionButton primary form={form}>
          {t("OK")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
