// テストで組む入口の準備 matomezu/testing/preload: bun test の preload に書く。DOM を使えるようにし（happy-dom）、
// 描くときに投げて止めた所が残ったテストは落とす（stopped-views.ts）
import { afterEach, expect } from "bun:test"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { takeStoppedViews, watchStoppedViews } from "./stopped-views"

GlobalRegistrator.register()
watchStoppedViews()
afterEach(() => {
  expect(takeStoppedViews(), "a view stopped while rendering").toEqual([])
})
