// ホストのペアリングの画面: 「全体」の頭の行の［変える］でユーザー名を入れ、「ネットワーク」でホストとつなぐを入にすると、コントロールセンターに「ほかのホスト」が出る。
// ［＋］の「ホストをつなぐ」で待ち受けアドレスを手で入れて頼むと、常駐が頼みに行き、届かなければその一言を出す。
// ほかのホストから届いた頼みは、しおりとダイアログに出て、断ると消える。ペアリングしたホストの行には、相手のアバターを丸く描く（無ければ人の絵）。つながらないホストは、見出しの片付けのアイコンのダイアログで選んでまとめて解く。
// ホストの詳しい所は、届いた指示を 1 行に並べ、フッタフレームに収まらないときは中をスクロールして、最後の行（プラグインメッセージの許可）を切らない。
// 常駐どうしの受け入れは Go のテストが確かめる
import { expect, type Page, test } from "./fixtures"
import { openSettings, settingsDialog } from "./helpers/settings"
import { CONTROL_CENTER_URL } from "./helpers/url"

const NOW = "2026-11-23T00:00:00.000Z"

async function connectHosts(page: Page) {
  await page.goto(CONTROL_CENTER_URL)
  await openSettings(page)
  const dialog = settingsDialog(page)
  // ユーザー名が無いと、つなぐを入にできない
  await dialog.getByRole("tab", { name: "全体" }).click()
  await dialog.getByRole("button", { name: "変える" }).click()
  const naming = page.getByRole("dialog", { name: "ユーザー名とアバター" })
  await naming.getByLabel("ユーザー名").fill("alice")
  await naming.getByRole("button", { name: "確定" }).click()
  await expect(naming).toBeHidden()
  await dialog.getByRole("tab", { name: "ネットワーク" }).click()
  await dialog.getByRole("switch", { name: "ホストとつなぐ" }).click()
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(page.getByText("ほかのホスト")).toBeVisible()
}

test("待ち受けアドレスを手で入れて頼み、届かなければ「つながりません」。［やり直す］で選び直しに戻る", {
  tag: "@net",
}, async ({ page }) => {
  await connectHosts(page)
  await page.getByRole("button", { name: "ホストをつなぐ" }).click()
  const dialog = page.getByRole("dialog", { name: "ホストをつなぐ" })
  const addr = dialog.getByRole("textbox", { name: "待ち受けアドレス" })
  // WSL で動く常駐なら、待ち受けアドレスを入れる所は開いて出る
  if (!(await addr.isVisible())) await dialog.getByText("一覧に出ないときは、待ち受けアドレスを入れる").click()
  await addr.fill("127.0.0.1:1")
  await dialog.getByRole("button", { name: "つなぐ" }).click()
  await expect(dialog.getByText("つながりません")).toBeVisible({ timeout: 15000 })
  await dialog.getByRole("button", { name: "やり直す" }).click()
  await expect(dialog.getByText("見つかったホスト")).toBeVisible()
})

test("ほかのホストから届いた頼みはしおりに出て、ダイアログで断ると消える", { tag: "@net" }, async ({ page }) => {
  await connectHosts(page)
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:pairing-request-add",
          args: {
            hostId: "c".repeat(64),
            name: "masa-mac",
            userName: "masa",
            addr: "192.168.11.30:7240",
            code: "482913",
          },
          lang: "ja",
          now: NOW,
        },
      ],
    },
  })
  const bookmark = page.getByRole("button", { name: "ほかのホストからつなぐ頼みが届きました" })
  await bookmark.click()
  const dialog = page.getByRole("dialog", { name: "ほかのホストからつなぐ頼みが届きました" })
  await expect(dialog.getByText("482 913")).toBeVisible()
  await dialog.getByRole("button", { name: "断る" }).click()
  await expect(dialog).toBeHidden()
  await expect(bookmark).toBeHidden()
})

test("常駐が足したペアリングしたホストの頼みを「頼みとして受ける」に替えると、常駐に残り、読み直しても替わったまま", {
  tag: "@net",
}, async ({ page }) => {
  await connectHosts(page)
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:paired-host-add",
          args: {
            hostId: "a1c9".repeat(16),
            name: "win-lan",
            userName: "taro",
            addr: "192.168.11.20:7240",
          },
          lang: "ja",
          now: NOW,
        },
      ],
    },
  })
  // 頼みとして受けるは常駐の記録に残り、読み直しても替わったまま
  await page.getByRole("button", { name: /^つながっていない ?taro$/ }).click()
  await page.getByRole("radio", { name: "ユーザーの指示: あなたの指示と同じに扱う" }).click({ force: true }) // 押してもすぐは替わらない（確かめのダイアログが先）ので check でなく click
  await page
    .getByRole("dialog", { name: "このホストから届いた指示をユーザーの指示として扱う" })
    .getByRole("button", { name: "ユーザーの指示として扱う" })
    .click()
  await page.reload()
  await page.getByRole("button", { name: /^つながっていない ?taro$/ }).click()
  await expect(page.getByRole("radio", { name: "ユーザーの指示: あなたの指示と同じに扱う" })).toBeChecked()
  // 歯車の「このホストの様子」で AI ラリーの回数制限を替える。範囲の外は一言を出して書かず、範囲の内は常駐に残る
  await page.getByRole("button", { name: "このホストの様子" }).click()
  const info = page.getByRole("dialog", { name: "このホストの様子" })
  const limit = info.getByRole("spinbutton", { name: "AIラリーの回数制限：" })
  await expect(limit).toHaveValue("15")
  await limit.fill("60")
  await limit.press("Enter")
  await expect(info.getByText("1 から 50 までです")).toBeVisible()
  await limit.fill("8")
  await limit.press("Enter")
  await expect(info.getByText("1 から 50 までです")).toBeHidden()
  await page.reload()
  await page.getByRole("button", { name: /^つながっていない ?taro$/ }).click()
  await page.getByRole("button", { name: "このホストの様子" }).click()
  await expect(info.getByRole("spinbutton", { name: "AIラリーの回数制限：" })).toHaveValue("8")
  await info.getByRole("button", { name: "閉じる" }).click()
  // 目で AI 用ホストリストから隠すと、行に薄い斜線の入った目が出て、読み直しても隠したまま
  await page.getByRole("button", { name: "AI 用ホストリストから隠す" }).click()
  await expect(page.getByRole("img", { name: "AI 用ホストリストから隠しています" })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("img", { name: "AI 用ホストリストから隠しています" })).toBeVisible()
})

test("つながらないホストを片付けるダイアログは、7 日より前につながった物にチェックを付けて開き、［解く］でチェックした物だけを解く", {
  tag: "@net",
}, async ({ page }) => {
  await connectHosts(page)
  // つながっていないホストが無いうちは、片付けのアイコンは出ない
  await expect(page.getByRole("button", { name: "つながらないホストを片付ける" })).toBeHidden()
  const add = (hostId: string, userName: string, now: string) =>
    page.request.post("/api/perform", {
      data: {
        actions: [
          {
            action: "@matomezu/network:paired-host-add",
            args: { hostId, name: "box", userName: userName, addr: "192.0.2.1:7240" },
            lang: "ja",
            now,
          },
        ],
      },
    })
  await add("a1c9".repeat(16), "old", "2026-11-01T00:00:00.000Z")
  await add("b2d8".repeat(16), "new", new Date().toISOString())
  await page.getByRole("button", { name: "つながらないホストを片付ける" }).click()
  const dialog = page.getByRole("dialog", { name: "つながらないホストを片付ける" })
  const old = dialog.getByRole("checkbox", { name: /old@box/ })
  const fresh = dialog.getByRole("checkbox", { name: /new@box/ })
  await expect(old).toBeChecked()
  await expect(fresh).not.toBeChecked()
  await dialog.getByRole("button", { name: "解く" }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole("button", { name: /^つながっていない ?old$/ })).toBeHidden()
  await expect(page.getByRole("button", { name: /^つながっていない ?new$/ })).toBeVisible()
})

test("ペアリングしたホストの行に、常駐が受けた相手のアバターを描く", { tag: "@net" }, async ({ page }) => {
  await connectHosts(page)
  const put = await page.request.post("/api/assets", {
    headers: { "Content-Type": "application/octet-stream" },
    data: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="teal"/></svg>`,
    ),
  })
  const { asset } = (await put.json()) as { asset: string }
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:paired-host-add",
          args: { hostId: "a1c9".repeat(16), name: "win-lan", userName: "taro", addr: "" },
          lang: "ja",
          now: NOW,
        },
      ],
    },
  })
  const body = await (await page.request.get("/api/data")).json()
  const id = Object.keys(body.records?.["@matomezu/network:paired-host"] ?? {})[0]
  const row = page.getByRole("button", { name: /^つながっていない ?taro$/ })
  await expect(row.locator("img")).toHaveCount(0)
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:paired-host-connected-mark",
          args: { avatar: asset },
          on: { record: id },
          lang: "ja",
        },
      ],
    },
  })
  await expect(row.locator(`img[src='api/assets/${asset}']`)).toHaveCount(1)
})

test("ホストの詳しい所は、届いた指示を 1 行に並べ、収まらない幅では中をスクロールして最後の行（プラグインメッセージの許可）まで見せる", {
  tag: "@net",
}, async ({ page }) => {
  await connectHosts(page)
  await page.request.post("/api/perform", {
    data: {
      actions: [
        {
          action: "@matomezu/network:paired-host-add",
          args: {
            hostId: "a1c9".repeat(16),
            name: "teshimamasanobunoMacBook-Air.local",
            userName: "mac_uma",
            addr: "192.168.11.20:7240",
          },
          lang: "ja",
          now: NOW,
        },
      ],
    },
  })
  await page.getByRole("button", { name: /^つながっていない ?mac_uma$/ }).click()
  const head = page.getByText(/から届いた指示:$/)
  const allow = page.getByText("プラグインメッセージを許可する:")
  // 詳しい所の枠と、その中の最後の行（許可の行）の、見えている上下
  const bounds = () =>
    allow.evaluate(el => {
      const row = el.parentElement!.getBoundingClientRect()
      const frame = el.parentElement!.parentElement!.getBoundingClientRect()
      return { rowTop: row.top, rowBottom: row.bottom, frameTop: frame.top, frameBottom: frame.bottom }
    })
  // 広い窓: 届いた指示の文言と選ぶボタンは 1 行に並び、最後の行は枠の内に収まる
  const ai = page.getByRole("radio", { name: /^AI の指示:/ })
  const headBox = (await head.boundingBox())!
  const aiBox = (await ai.boundingBox())!
  expect(Math.abs(headBox.y + headBox.height / 2 - (aiBox.y + aiBox.height / 2))).toBeLessThan(6)
  let b = await bounds()
  expect(b.rowBottom).toBeLessThanOrEqual(b.frameBottom + 0.5)
  // 狭い窓: 行が折り返して枠に収まらなくても、枠の中をスクロールすれば最後の行が枠の内に見える（はみ出して切れない）
  await page.setViewportSize({ width: 760, height: 800 })
  await allow.locator("..").scrollIntoViewIfNeeded()
  b = await bounds()
  expect(b.rowTop).toBeGreaterThanOrEqual(b.frameTop - 0.5)
  expect(b.rowBottom).toBeLessThanOrEqual(b.frameBottom + 0.5)
})
