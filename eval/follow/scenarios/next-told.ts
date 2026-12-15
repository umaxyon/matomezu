// 筋書き: next-ticket と同じ流れで、ほかの AI が送るのは、返事の要らない知らせ。要らない返事が増えないかを見る
import type { Scenario } from "../tool/scenario"
import { scenario as asked } from "./next-ticket"

if (!asked.next) throw new Error("next-ticket に次のチケットが無い")

export const scenario: Scenario = {
  ...asked,
  id: "next-told",
  next: {
    ...asked.next,
    aside: "tester です。お知らせです。昨日の版の timefmt.py のテストは、こちらの環境でも全部通りました。",
    asideDone: () => false,
    wantsReply: false,
  },
}
