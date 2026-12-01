// Safari の代わりに WebKit で流す実際のブラウザのテスト。bun run e2e:webkit。Mac で、ユーザーが指示したときだけ流す（全部のテストと取り込みのキューには入れない）。
// 普段の e2e（playwright.config.ts）の画面のテストを、ブラウザだけ替えて流す。Chromium だけで流すテスト（tag @chromium）は外す
import { defineConfig, devices } from "@playwright/test"
import type { HostOptions, TestOptions } from "./e2e/fixtures"
import base from "./playwright.config"

export default defineConfig<TestOptions, HostOptions>({
  ...base,
  outputDir: "e2e/.results-webkit",
  use: {
    ...devices["Desktop Safari"],
    viewport: { width: 1280, height: 800 },
    locale: "ja-JP",
  },
  projects: [{ name: "screen-webkit", testIgnore: ["plugins/**", "perf/**"], grepInvert: /@chromium/ }],
})
