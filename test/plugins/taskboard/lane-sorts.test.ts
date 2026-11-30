// レーンごとの並べ方（taskboard/board の LANE_SORTS）: 画面の場所に入り（履歴には積まない）、場所を当てはめると戻る。形に合わない値は落とす

import { expect, test } from "bun:test"
import { LANE_SORTS } from "../../../web/src/plugins/taskboard/board"
import { DEFAULT_SORT, type SortRules } from "../../../web/src/plugins/taskboard/board/sort"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { newStore } from "../../support"

// 完了のレーンを id の昇順にし、優先度を先に比べる並べ方
const ASCENDING: SortRules = [
  { key: "priority", desc: false, on: true },
  ...DEFAULT_SORT.filter(r => r.key !== "priority").map(r => (r.key === "id" ? { ...r, desc: false } : r)),
]
const SORTS = { p1: { done: ASCENDING } }

test("並べ方は窓ごとの値で、画面の場所に入るが履歴には積まない", () => {
  expect(LANE_SORTS.id).toBe("@matomezu/taskboard:lane-sorts")
  expect(LANE_SORTS.scope).toBe("window")
  expect(LANE_SORTS.address).toBe("replace")
})

test("並べ方を変えた場所を当てはめると（読み直したのと同じ）並べ方が戻る", () => {
  const store = newStore()
  store.setPluginState(LANE_SORTS.id, WINDOW_PLACE, SORTS)
  const placed = store.address()
  const reloaded = newStore()
  reloaded.locate(placed)
  expect(pluginValueOf(reloaded.state.getState().pluginValues, WINDOW_PLACE, LANE_SORTS)).toEqual(SORTS)
})

test("項目が欠けたり重なったりした並べ方・知らない項目は、形に合わないので落とす", () => {
  const check = (rules: unknown) => LANE_SORTS.schema!.safeParse({ p1: { done: rules } }).success
  expect(check(ASCENDING)).toBe(true)
  expect(check(ASCENDING.slice(1))).toBe(false)
  expect(check([...ASCENDING.slice(1), ASCENDING[1]])).toBe(false)
  expect(check(ASCENDING.map(r => (r.key === "tag" ? { ...r, key: "kind" } : r)))).toBe(false)
  expect(check(ASCENDING.map(r => ({ ...r, on: "yes" })))).toBe(false)
})
