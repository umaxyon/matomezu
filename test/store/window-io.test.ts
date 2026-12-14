// インスタンスが受け取る、ブラウザの窓の口（クリップボードに書く・ファイルをダウンロードする・画面と同じ所のファイルを読む・窓のタイトルを替える・新しいタブで開く・字の @font-face のファイルの URL・利用者が端末で打つ matomezu の名前）
import { expect, test } from "bun:test"
import { BUILTIN } from "../../web/src/plugins"
import { createMatomezu } from "../../web/src/store/create"

test("copyText は渡した口に文字をそのまま渡し、口が無ければ E404 で断る", async () => {
  const written: string[] = []
  const store = createMatomezu({
    plugins: BUILTIN,
    copyText: async text => {
      written.push(text)
    },
  })
  await store.copyText("matomezu open")
  expect(written).toEqual(["matomezu open"])
  await expect(createMatomezu({ plugins: BUILTIN }).copyText("x")).rejects.toMatchObject({ code: "E404" })
})

test("downloadText は渡した口にファイル名と文字をそのまま渡し、口が無ければ E431 で断る", () => {
  const files: [string, string][] = []
  const store = createMatomezu({ plugins: BUILTIN, downloadText: (name, text) => files.push([name, text]) })
  store.downloadText("a.md", "# a\n")
  expect(files).toEqual([["a.md", "# a\n"]])
  expect(() => createMatomezu({ plugins: BUILTIN }).downloadText("a.md", "x")).toThrow(
    expect.objectContaining({ code: "E431" }),
  )
})

test("setWindowTitle は渡した口にタイトルを渡し、口が無ければ何もしない", () => {
  const titles: string[] = []
  createMatomezu({ plugins: BUILTIN, setWindowTitle: t => titles.push(t) }).setWindowTitle("matomezu の開き方")
  expect(titles).toEqual(["matomezu の開き方"])
  expect(() => createMatomezu({ plugins: BUILTIN }).setWindowTitle("x")).not.toThrow()
})

test("windowTitle は渡した口の今のタイトルを返し、口が無ければ空", () => {
  expect(createMatomezu({ plugins: BUILTIN, windowTitle: () => "matomezu" }).windowTitle()).toBe("matomezu")
  expect(createMatomezu({ plugins: BUILTIN }).windowTitle()).toBe("")
})

test("command は渡した、利用者が端末で打つ matomezu の名前で、渡さなければ matomezu", () => {
  expect(createMatomezu({ plugins: BUILTIN, command: "matomezu.cmd" }).command).toBe("matomezu.cmd")
  expect(createMatomezu({ plugins: BUILTIN }).command).toBe("matomezu")
})

test("openInNewTab は渡した口に URL を渡し、口が無ければ何もしない。fontsCss は渡した URL で、無ければ空", () => {
  const opened: string[] = []
  const store = createMatomezu({
    plugins: BUILTIN,
    openInNewTab: url => opened.push(url),
    fontsCss: "http://h/fonts/a.css",
  })
  store.openInNewTab("https://example.com/")
  expect(opened).toEqual(["https://example.com/"])
  expect(store.fontsCss).toBe("http://h/fonts/a.css")
  const bare = createMatomezu({ plugins: BUILTIN })
  expect(() => bare.openInNewTab("https://example.com/")).not.toThrow()
  expect(bare.fontsCss).toBe("")
})

test("readFile は渡した口に url を渡して中身を返し、口が無ければ E449 で断る", async () => {
  const asked: string[] = []
  const store = createMatomezu({
    plugins: BUILTIN,
    readFile: async url => {
      asked.push(url)
      return new Blob(["a"])
    },
  })
  expect(await (await store.readFile("api/assets/x")).text()).toBe("a")
  expect(asked).toEqual(["api/assets/x"])
  await expect(createMatomezu({ plugins: BUILTIN }).readFile("x")).rejects.toMatchObject({ code: "E449" })
})
