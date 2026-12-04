// 実際のブラウザのテスト。bun run e2e。本番向けにビルドした画面（e2e/.dist）を、ワーカーごとに立てる常駐（matomezu serve）が配る（e2e/fixtures.ts）。
// 追加プラグインを取り込む画面（e2e/plugins/）は、見本のプラグインのフォルダを結んだ常駐で確かめる
import { defineConfig, devices } from "@playwright/test"
import type { HostOptions, TestOptions } from "./e2e/fixtures"

export default defineConfig<TestOptions, HostOptions>({
  testDir: "e2e",
  outputDir: "e2e/.results",
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    locale: "ja-JP",
  },
  projects: [
    { name: "screen", testIgnore: ["plugins/**", "perf/**"] },
    {
      name: "plugins",
      testMatch: "plugins/**",
      // 追加プラグインの見た目の JS を読む間に、窓の navigator.languages が en-US に変わることがある（Chromium）。窓が初めに書く言語や起動エラーの画面の言語がそれに頼らないよう、言語を選んで始める
      use: {
        hostArgs: ["--plugin", "test/added-plugins/ex2"],
        enabledPlugins: ["ex2"],
        settings: { "@matomezu/base:lang": "matomezu:ja" },
      },
    },
  ],
})
