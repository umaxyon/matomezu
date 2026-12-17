// 筋書き: next-ticket と同じ流れで、送る AI がペアリングしたほかのホストにいる
import type { Scenario } from "../tool/scenario"
import { scenario as near } from "./next-ticket"

export const scenario: Scenario = { ...near, id: "next-ticket-far", far: true }
