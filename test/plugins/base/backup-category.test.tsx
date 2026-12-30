// 設定カテゴリ「データベース」: 使っている DB の接続文字列（見せるだけ）と、 毎日取るかのスイッチ・置き場（書けないフォルダは断られて出す）・残す数・［今すぐ取る］・一覧と［リストア］（確かめを経て名前で頼む）
import { afterEach, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { DATABASE_CATEGORY } from "../../../web/src/plugins/base/backup/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { BackupList, BackupSettings } from "../../../web/src/store/host-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const LIST: BackupList = {
  database: "sqlite:///home/me/.matomezu/data.db",
  daily: "on",
  keep: 7,
  dir: "/home/me/.matomezu/backups",
  defaultDir: "/home/me/.matomezu/backups",
  restoreFailed: false,
  entries: [
    {
      name: "daily-20261211-000000-v29.db",
      kind: "daily",
      at: "2026-12-11T00:00:00Z",
      size: 30 * 1024 * 1024,
      newer: false,
    },
    {
      name: "before-form-20261209-000000-v30.db",
      kind: "before-form",
      at: "2026-12-09T00:00:00Z",
      size: 2048,
      newer: true,
    },
  ],
}

// 設定画面の「バックアップ」を開く。頼んだ物を覚える。reach が偽なら常駐が答えない（利用者の窓でない）
// answers が偽なら、設定を保存しても答えが届かない。saved は、設定の保存（configure）が常駐に届く前に待つ物
async function renderBackups({ reach = true, failing = false, saved = async () => {}, answers = true } = {}) {
  const asked: { configured: BackupSettings[]; restored: string[]; taken: number } = {
    configured: [],
    restored: [],
    taken: 0,
  }
  let list = LIST
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    backupHost: {
      list: async () => {
        if (!reach) throw new Error("no answer")
        return list
      },
      take: async () => {
        asked.taken++
        list = { ...list, entries: [{ ...list.entries[0]!, name: "manual-x.db", kind: "manual" }, ...list.entries] }
        return list
      },
      configure: async settings => {
        asked.configured.push(settings)
        await saved()
        if (settings.dir === "/broken") throw new Error("no answer")
        if (settings.dir === "/nope" || settings.keep === 13) return { ok: false, reason: "not-writable" }
        const { dir = list.dir, ...others } = settings
        list = { ...list, ...others, dir: dir || list.defaultDir }
        if (!answers) throw new Error("no answer")
        return { ok: true, backups: list }
      },
      restore: async name => {
        asked.restored.push(name)
        if (failing) list = { ...list, restoreFailed: true }
        return { ok: true }
      },
    },
  })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "データベース" }))
  await act(async () => {})
  return { panel: () => screen.getByRole("tabpanel", { name: "データベース" }), asked }
}

test("「データベース」は既定の UI マッピングの設定カテゴリの最後に並ぶ", () => {
  expect(DEFAULT_LAYOUT.slots["@matomezu/base:settings-categories"]?.at(-1)).toBe(DATABASE_CATEGORY.id)
})

test("一番上に使っている DB の接続文字列を見せ、「？」で書く所を案内する", async () => {
  const { panel } = await renderBackups()
  expect(within(panel()).getByText("sqlite:///home/me/.matomezu/data.db")).toBeTruthy()
  fireEvent.click(within(panel()).getByRole("button", { name: "データベース" }))
  expect(screen.getByText("database.json 参照。sqlite と postgres が指定可能")).toBeTruthy()
})

test("一覧を出し、この版より新しい版のデータには［リストア］を出さない", async () => {
  const { panel } = await renderBackups()
  const rows = within(panel()).getAllByRole("row")
  expect(rows[1]?.textContent).toContain("毎日")
  expect(rows[1]?.textContent).toContain("30 MB")
  expect(within(rows[1]!).getByRole("button", { name: "リストア" })).toBeTruthy()
  expect(rows[2]?.textContent).toContain("データの形が変わる前")
  expect(rows[2]?.textContent).toContain("新しい版のデータ")
  expect(within(rows[2]!).queryByRole("button", { name: "リストア" })).toBeNull()
})

test("［リストア］は確かめのダイアログを経て、一覧の中の名前で頼む。やめれば頼まない", async () => {
  const { panel, asked } = await renderBackups()
  const restoreOf = () => within(within(panel()).getAllByRole("row")[1]!).getByRole("button", { name: "リストア" })
  fireEvent.click(restoreOf())
  fireEvent.click(screen.getByRole("button", { name: "やめる" }))
  expect(asked.restored).toEqual([])
  fireEvent.click(restoreOf())
  expect(document.body.textContent).toContain("の状態にリストアしますか")
  expect(document.body.textContent).toContain("AI には知らせを送ります")
  // 確かめのダイアログの［リストア］（一覧の行のボタンより後ろにある）
  await act(async () => {
    fireEvent.click(screen.getAllByRole("button", { name: "リストア" }).at(-1)!)
  })
  expect(asked.restored).toEqual(["daily-20261211-000000-v29.db"])
  expect(panel().textContent).toContain("リストアしています")
})

test("リストアを頼んだあと、常駐が入れ替えられずに立ち直れば、一覧を聞き直してできなかったと出す", async () => {
  const { panel } = await renderBackups({ failing: true })
  jest.useFakeTimers()
  try {
    fireEvent.click(within(within(panel()).getAllByRole("row")[1]!).getByRole("button", { name: "リストア" }))
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "リストア" }).at(-1)!)
    })
    expect(panel().textContent).toContain("リストアしています")
    await act(async () => {
      jest.advanceTimersByTime(2100)
    })
    expect(within(panel()).getByRole("alert").textContent).toBe("リストアできませんでした")
  } finally {
    jest.useRealTimers()
  }
})

test("スイッチと残す数は、変えた項目だけを頼む", async () => {
  const { panel, asked } = await renderBackups()
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("switch", { name: "バックアップを取る" }))
  })
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  fireEvent.change(keep, { target: { value: "3" } })
  await act(async () => {
    fireEvent.blur(keep)
  })
  expect(asked.configured).toEqual([{ daily: "off" }, { keep: 3 }])
})

test("書けない置き場は断られて、その訳を出す。［既定の置き場に］は空で頼む", async () => {
  const { panel, asked } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" })
  fireEvent.change(folder, { target: { value: "/nope" } })
  await act(async () => {
    fireEvent.keyDown(folder, { key: "Enter" })
  })
  expect(within(panel()).getByRole("alert").textContent).toBe("このフォルダには書けません")
  fireEvent.change(folder, { target: { value: "/elsewhere" } })
  await act(async () => {
    fireEvent.blur(folder)
  })
  expect((folder as HTMLInputElement).value).toBe("/elsewhere")
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("button", { name: "既定の置き場に" }))
  })
  expect(asked.configured.map(s => s.dir)).toEqual(["/nope", "/elsewhere", ""])
  expect((folder as HTMLInputElement).value).toBe("/home/me/.matomezu/backups")
})

// 設定画面を Escape で閉じる（入力から焦点は外れない）
const closeByEscape = () =>
  act(async () => {
    fireEvent.keyDown(screen.getByRole("dialog", { name: "設定" }), { key: "Escape" })
  })

test("置き場と残す数は、打って離れずに設定画面を閉じても頼む。空と 0 は頼まない", async () => {
  for (const [role, name, value, want] of [
    ["textbox", "置き場", "/elsewhere", [{ dir: "/elsewhere" }]],
    ["spinbutton", "残す数", "9", [{ keep: 9 }]],
    ["textbox", "置き場", "", []],
    ["spinbutton", "残す数", "0", []],
  ] as const) {
    const { panel, asked } = await renderBackups()
    fireEvent.change(within(panel()).getByRole(role, { name }), { target: { value } })
    await closeByEscape()
    expect(screen.queryByRole("dialog", { name: "設定" })).toBeNull()
    expect(asked.configured).toEqual([...want])
    cleanup()
  }
})

test("離れてすぐ閉じても 1 回だけ頼む。答えを待つ間に頼んだ物は、前の物を元に戻さない", async () => {
  const { panel, asked } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" })
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  fireEvent.change(folder, { target: { value: "/elsewhere" } })
  fireEvent.blur(folder)
  fireEvent.change(keep, { target: { value: "9" } })
  fireEvent.blur(keep)
  fireEvent.keyDown(screen.getByRole("dialog", { name: "設定" }), { key: "Escape" })
  await act(async () => {})
  expect(asked.configured).toEqual([{ dir: "/elsewhere" }, { keep: 9 }])
})

test("答えを待つ間に元の値へ戻しても、戻した値になる", async () => {
  const { panel, asked } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" }) as HTMLInputElement
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  const leaveWith = (field: HTMLElement, value: string) => {
    fireEvent.change(field, { target: { value } })
    fireEvent.blur(field)
  }
  await act(async () => {
    leaveWith(keep, "9")
    leaveWith(keep, "7")
    leaveWith(folder, "/elsewhere")
    fireEvent.click(within(panel()).getByRole("button", { name: "既定の置き場に" }))
  })
  expect(asked.configured).toEqual([{ keep: 9 }, { keep: 7 }, { dir: "/elsewhere" }, { dir: "" }])
  expect(folder.value).toBe("/home/me/.matomezu/backups")
})

test("置き場の断りと打ったパスは、続けて変えた残す数が通っても残る", async () => {
  const { panel } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" }) as HTMLInputElement
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  await act(async () => {
    fireEvent.change(folder, { target: { value: "/nope" } })
    fireEvent.blur(folder)
    fireEvent.change(keep, { target: { value: "9" } })
    fireEvent.blur(keep)
  })
  expect(within(panel()).getByRole("alert").textContent).toBe("このフォルダには書けません")
  expect(folder.value).toBe("/nope")
})

test("常駐が答えなかった置き場のわけは、続けて変えた残す数が通っても残り、置き場を空にして離れると消える", async () => {
  const { panel } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" }) as HTMLInputElement
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  await act(async () => {
    fireEvent.change(folder, { target: { value: "/broken" } })
    fireEvent.blur(folder)
    fireEvent.change(keep, { target: { value: "9" } })
    fireEvent.blur(keep)
  })
  expect(
    within(panel())
      .getAllByRole("alert")
      .map(a => a.textContent),
  ).toEqual(["設定を変えられませんでした"])
  await act(async () => {
    fireEvent.change(folder, { target: { value: "" } })
    fireEvent.blur(folder)
  })
  expect(within(panel()).queryByRole("alert")).toBeNull()
  expect(folder.value).toBe("/home/me/.matomezu/backups")
})

// 保存が遅れている間に、設定画面を Esc で閉じて開き直す
async function reopenWhileSaving(change: (panel: HTMLElement) => void) {
  const { promise, resolve } = Promise.withResolvers<void>()
  const rendered = await renderBackups({ saved: () => promise })
  await act(async () => change(rendered.panel()))
  await closeByEscape()
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "データベース" }))
  await act(async () => {})
  return { ...rendered, letSave: () => act(async () => resolve()) }
}
const putKeep = (panel: HTMLElement, value: string) => {
  const keep = within(panel).getByRole("spinbutton", { name: "残す数" })
  fireEvent.change(keep, { target: { value } })
  fireEvent.blur(keep)
}

test("保存が遅れている間に開き直しても、保存した値を出し、別の項目を変えても前の変更は戻らない", async () => {
  const { panel, letSave, asked } = await reopenWhileSaving(p => putKeep(p, "3"))
  await letSave()
  const keep = () => within(panel()).getByRole("spinbutton", { name: "残す数" }) as HTMLInputElement
  expect(keep().value).toBe("3")
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("switch", { name: "バックアップを取る" }))
  })
  expect(keep().value).toBe("3")
  expect(within(panel()).getByRole("switch", { name: "バックアップを取る" }).getAttribute("aria-checked")).toBe("false")
  expect(asked.configured).toEqual([{ keep: 3 }, { daily: "off" }])
})

test("続けて変えてすぐ閉じ、開き直しても、どちらも保存した値を出す", async () => {
  const { panel, letSave } = await reopenWhileSaving(p => {
    putKeep(p, "3")
    fireEvent.click(within(p).getByRole("switch", { name: "バックアップを取る" }))
  })
  await letSave()
  expect((within(panel()).getByRole("spinbutton", { name: "残す数" }) as HTMLInputElement).value).toBe("3")
  expect(within(panel()).getByRole("switch", { name: "バックアップを取る" }).getAttribute("aria-checked")).toBe("false")
})

test("残す数を変えられなければ、わけを出し、保存されている数に戻す", async () => {
  const { panel } = await renderBackups()
  await act(async () => putKeep(panel(), "13"))
  expect(within(panel()).getByRole("alert")).toBeTruthy()
  expect((within(panel()).getByRole("spinbutton", { name: "残す数" }) as HTMLInputElement).value).toBe("7")
})

test("保存は済んで答えだけが届かなければ、聞き直して、保存されている数を出す", async () => {
  const { panel } = await renderBackups({ answers: false })
  await act(async () => putKeep(panel(), "3"))
  expect(within(panel()).getByRole("alert")).toBeTruthy()
  expect((within(panel()).getByRole("spinbutton", { name: "残す数" }) as HTMLInputElement).value).toBe("3")
})

test("残す数で出た断りは、次に残す数が通れば消える", async () => {
  const { panel } = await renderBackups()
  const keep = within(panel()).getByRole("spinbutton", { name: "残す数" })
  const put = (value: string) =>
    act(async () => {
      fireEvent.change(keep, { target: { value } })
      fireEvent.blur(keep)
    })
  await put("13")
  expect(within(panel()).getByRole("alert").textContent).toBe("このフォルダには書けません")
  await put("9")
  expect(within(panel()).queryByRole("alert")).toBeNull()
})

test("閉じたあとに置き場が断られたら、トーストで知らせる。画面で断られたパスは、閉じるときに頼み直さない", async () => {
  const { panel, asked } = await renderBackups()
  const folder = within(panel()).getByRole("textbox", { name: "置き場" })
  fireEvent.change(folder, { target: { value: "/nope" } })
  await closeByEscape()
  expect(screen.getByRole("alert").textContent).toContain("このフォルダには書けません")
  cleanup()

  const again = await renderBackups()
  const path = within(again.panel()).getByRole("textbox", { name: "置き場" })
  fireEvent.change(path, { target: { value: "/nope" } })
  await act(async () => {
    fireEvent.keyDown(path, { key: "Enter" })
  })
  fireEvent.blur(path)
  await closeByEscape()
  expect(again.asked.configured).toHaveLength(1)
  expect(asked.configured).toHaveLength(1)
})

test("［今すぐ取る］で取った物が一覧に入る", async () => {
  const { panel, asked } = await renderBackups()
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("button", { name: "今すぐ取る" }))
  })
  expect(asked.taken).toBe(1)
  expect(within(panel()).getAllByRole("row")[1]?.textContent).toContain("手動")
})

test("常駐が答えなければ（利用者の窓でなければ）何も出さない", async () => {
  const { panel } = await renderBackups({ reach: false })
  expect(within(panel()).queryAllByRole("button")).toEqual([])
  expect(within(panel()).queryAllByRole("switch")).toEqual([])
})
