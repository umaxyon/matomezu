// bun test で DOM を使えるようにする（happy-dom）。描くときに投げて止めた所が残ったテストは落とす（test/stopped-views.ts）
import { afterEach } from "bun:test"
import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { takeStoppedViews, watchStoppedViews } from "./stopped-views"

GlobalRegistrator.register()
watchStoppedViews()
afterEach(() => {
  const left = takeStoppedViews()
  if (left.length > 0) throw new Error(`a view stopped while rendering:\n${left.join("\n")}`)
})
