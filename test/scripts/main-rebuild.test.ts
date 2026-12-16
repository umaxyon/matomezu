import { expect, test } from "bun:test"
import { rebuildsFor } from "../../scripts/main-rebuild"

test("変わったファイルから作り直す物を決める", () => {
  const embeds = new Set(["internal/engine/engine.js"])
  const none = { install: false, web: false, go: false, claudePlugin: false, codexPlugin: false }
  expect(rebuildsFor(["docs/concept.md", "test/x.test.ts"], embeds)).toEqual(none)
  expect(rebuildsFor(["web/src/core/stage.ts"], embeds)).toEqual({ ...none, web: true })
  expect(rebuildsFor(["third_party/gemoji/emoji.json"], embeds)).toEqual({ ...none, web: true })
  expect(rebuildsFor(["internal/engine/engine.js"], embeds)).toEqual({ ...none, go: true })
  expect(rebuildsFor(["internal/server/hub.go"], embeds)).toEqual({ ...none, go: true })
  expect(rebuildsFor(["bundled-plugins/minigames/mines/board.ts"], embeds)).toEqual({ ...none, go: true })
  expect(rebuildsFor(["bun.lock"], embeds)).toEqual({ ...none, install: true, web: true })
  expect(rebuildsFor(["clients/claude-code/hooks/x.sh"], embeds)).toEqual({ ...none, claudePlugin: true })
  expect(rebuildsFor(["clients/codex/hooks/hooks.json"], embeds)).toEqual({ ...none, codexPlugin: true })
  expect(rebuildsFor(["web/dist/index.html"], embeds)).toEqual(none)
})
