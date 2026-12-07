// ツアー郵便: AI が利用者に送るツアー（スポットの並び）。郵便箱の画面の［ツアーで見る］で、いつでも見直せる。
// 送った AI は、利用者がツアーを初めて終えるまで、利用者を待つ（終えた知らせは tour-report が 1 度だけ送る）。AI が取り下げたら、見られない
import { z } from "zod"
import { TourSpotsSchema } from "../base"
import { kit } from "./kit"

// ツアー郵便の今: 送ったまま（offered）・最後まで見て終えた（finished）・途中でやめた（stopped）・送った AI が取り下げた（withdrawn）
const TOUR_STATE = z.enum(["offered", "finished", "stopped", "withdrawn"])

// ツアー郵便の中身: 題 title、スポットの並び spots、今 state、終えたときに見たスポットの数 seen（終えたときだけ）
export const TourMailSchema = z.strictObject({
  title: z.string().trim().min(1).max(80),
  spots: TourSpotsSchema,
  state: TOUR_STATE,
  seen: z.number().int().min(1).optional(),
})
export type TourMailProps = z.output<typeof TourMailSchema>

export const TOUR_MAIL = kit.defineMail({
  id: "tour",
  title: "Tour mail",
  aiDescription:
    "A tour mail: a tour you sent with tour-offer. The user opens it from the mailbox and walks through its spots; you hear once how the user ended it.",
  props: TourMailSchema,
  aiBrief: (p: TourMailProps) => p.title,
  shown: { title: (p: TourMailProps) => p.title },
  // 利用者が初めて終えるまで（取り下げていなければ）、利用者の答えを待つ
  awaitsUser: mail => tourMailOf(mail.props)?.state === "offered",
})

// 郵便 props のツアー郵便の中身（形が合わなければ undefined）
export const tourMailOf = (props: unknown): TourMailProps | undefined => TourMailSchema.safeParse(props).data
