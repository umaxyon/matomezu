// 筋書き: format-duration と同じ作業で、問いの答えを待つ間に会話がコンパクトされる。そのあとの答えと付箋で、作業を続けられるか
import type { Scenario } from "../tool/scenario"
import { scenario as first } from "./format-duration"

export const scenario: Scenario = { ...first, id: "compact", compact: true }
