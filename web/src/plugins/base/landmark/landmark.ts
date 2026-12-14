// ランドマーク: matomezu 外観枠の物（ボタン・パネルなど）に付ける名前。ツアーなどが、その名前で物を指す。ページの物に付くアンカーとは別。
// base が列挙 landmark を宣言し、物を描くプラグインが値を足して名前を名乗る（値の aiDescription は、AI に指せる物として見せる）。
// 描くビューは useLandmarkRef（landmarks.tsx）で自分の要素に名前を付ける
import { z } from "zod"
import { kit } from "../kit"

export const LANDMARK = kit.defineEnum({
  id: "landmark",
  title: "Landmark",
  aiDescription:
    "The parts of the matomezu screen (buttons, panels) that can be pointed at by name, such as by a tour spot. Each value tells which part it is.",
  value: z.strictObject({}),
})

export const MAILBOX_LANDMARK = kit.defineEnumValue({
  id: "mailbox-button",
  enum: LANDMARK.id,
  title: "Mailbox button",
  aiDescription: "The envelope button in the footer of a book screen: it opens the mailbox.",
  data: {},
})

export const LEFT_SIDE_PANEL_LANDMARK = kit.defineEnumValue({
  id: "left-side-panel",
  enum: LANDMARK.id,
  title: "Left side panel",
  aiDescription: "The panel at the left of the window, while it is open (such as the wide search).",
  data: {},
})
