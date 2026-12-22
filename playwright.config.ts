// 実際のブラウザのテスト。bun run e2e。本番向けにビルドした画面（e2e/.dist）を、ワーカーごとに立てる常駐（matomezu serve）が配る（e2e/fixtures.ts）。
// 追加プラグインを取り込む画面（e2e/plugins/）は、見本のプラグインのフォルダを結んだ常駐で確かめる
import { resolve } from "node:path"
import { defineConfig, devices } from "@playwright/test"
import type { HostOptions, TestOptions } from "./e2e/fixtures"

// ワーカーごとの常駐のホーム（e2e/.home-N）。追加プラグインを保管庫（plugins/）に写すので、テストとして拾わない
const HOMES = /[\\/]\.home-[^\\/]+[\\/]/

export default defineConfig<TestOptions, HostOptions>({
  testDir: "e2e",
  outputDir: "e2e/.results",
  // ワーカーごとに常駐と Chrome を 1 つずつ立てるので、並べる数でメモリが決まる。既定（コアの数の半分）に任せず数を決める
  workers: Number(process.env.MATOMEZU_E2E_WORKERS) || 6,
  // 止まった所を書くレポーターを、手元とキューで同じに掛ける。json の報告はファイルを頼まれたとき（取り込みのキュー）だけ足す
  reporter: [
    ["list"],
    [resolve("scripts/e2e-stopped-at.ts")],
    ...(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ? [["json"] as ["json"]] : []),
  ],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    locale: "ja-JP",
  },
  projects: [
    { name: "screen", testIgnore: ["plugins/**", "perf/**", HOMES] },
    {
      name: "plugins",
      // screen のあとに流れるので、ファイルごとに分けると、長い 1 つのファイルが最後に 1 つのワーカーに残る。テストごとに分ける
      fullyParallel: true,
      testMatch: "plugins/**",
      testIgnore: HOMES,
      // 言語を選んだ状態で始める
      use: {
        hostArgs: ["--plugin", "test/added-plugins/ex2"],
        enabledPlugins: ["ex2"],
        settings: { "@matomezu/base:lang": "matomezu:ja" },
      },
    },
  ],
})
