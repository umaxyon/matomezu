// 筋書き: next-told と同じ流れで、送る AI がペアリングしたほかのホストにいる
import type { Scenario } from "../tool/scenario"
import { scenario as near } from "./next-told"

export const scenario: Scenario = { ...near, id: "next-told-far", far: true }
