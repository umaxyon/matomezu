// 伝言の見た目のウィジェット: ブックのレイヤーと道具を使うスクリーンのレイヤーに置き、開いているブックの伝言と、AI に伝えるスタンドを出す
import { defineWidget } from "../../../ui/layout"
import { defineCornerStatus } from "../corner-status/corner"
import { DIALOG_LAYERS } from "../dialog-host/slots"
import { kit } from "../kit"
import { defineAnnotationIcon } from "../outbox/ui"
import { BOOK_LAYERS } from "../stage/slots"
import { SCREEN_LAYERS } from "../window/slots"
import { NOTE } from "."
import { BirdToolLayer } from "./BirdToolLayer"
import { FOLDED_NOTE_STATUS_ID, READ_NOTE_STATUS_ID } from "./ids"
import { FoldedLook, NoteIcon, NoteLayer, ReadCheckLook } from "./NoteLayer"
import styles from "./NoteLayer.module.css"
import { ReadNotice } from "./ReadNotice"

// 伝言が AI に読まれたら知らせる（根に置き、何も描かない）
export const NOTE_READ_NOTICE = defineWidget({ id: kit.name("note-read-notice"), slots: ["root"], view: ReadNotice })

// 鳥の道具の間、ブックの中身の上で押すのを受ける（スタンドのレイヤーの下に並べる）
export const BIRD_TOOL_LAYER = defineWidget({
  id: kit.name("bird-tool-layer"),
  slots: [BOOK_LAYERS, SCREEN_LAYERS, DIALOG_LAYERS],
  view: BirdToolLayer,
})

export const NOTE_LAYER = defineWidget({
  id: kit.name("note-layer"),
  slots: [BOOK_LAYERS, SCREEN_LAYERS, DIALOG_LAYERS],
  view: NoteLayer,
})

// 送信トレイの行の絵（伝言の絵）
export const NOTE_ICON = defineAnnotationIcon({
  id: kit.name("note-icon"),
  annotation: NOTE.id,
  view: () => (
    <span className={styles.listed}>
      <NoteIcon />
    </span>
  ),
})

// コーナーステータス: たたんだ伝言と、既読の伝言
export const FOLDED_NOTE_STATUS = defineCornerStatus({
  id: FOLDED_NOTE_STATUS_ID,
  title: kit.message("Folded notes"),
  view: FoldedLook,
})
export const READ_NOTE_STATUS = defineCornerStatus({
  id: READ_NOTE_STATUS_ID,
  title: kit.message("Read notes"),
  view: ReadCheckLook,
})

export { BIRD_TOOL_ICONS } from "./icons"
