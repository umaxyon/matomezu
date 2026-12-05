import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { copyBook, hasLine, hasOf } from "../../scripts/integration-dev"

const vault = () => mkdtempSync(join(tmpdir(), "integration-dev-"))

// 書き手が開いたままの WAL の DB を写せて、写しが開けて中身がある。前の写しの -wal・-shm は消え、追加プラグインも写る。写す元には書かない
test("copyBook copies a WAL database while its writer keeps it open", () => {
  const from = vault()
  const to = vault()
  const w = new Database(join(from, "data.db"))
  w.exec("PRAGMA journal_mode=WAL; CREATE TABLE t(x); INSERT INTO t VALUES (1), (2)")
  mkdirSync(join(from, "plugins", "@a", "b"), { recursive: true })
  writeFileSync(join(from, "plugins", "@a", "b", "matomezu.json"), "{}")
  writeFileSync(join(from, "host.key"), "key")
  writeFileSync(join(to, "data.db-wal"), "old")
  writeFileSync(join(to, "cookies.json"), "kept")
  const before = readFileSync(join(from, "data.db"))
  try {
    copyBook(from, to)
    expect(readFileSync(join(from, "data.db")).equals(before)).toBe(true)
  } finally {
    w.close()
  }
  const c = new Database(join(to, "data.db"), { readonly: true })
  expect(c.query("SELECT count(*) AS n FROM t").get()).toEqual({ n: 2 })
  c.close()
  expect(existsSync(join(to, "data.db-wal"))).toBe(false)
  expect(existsSync(join(to, "plugins", "@a", "b", "matomezu.json"))).toBe(true)
  expect(existsSync(join(to, "host.key"))).toBe(false)
  expect(readFileSync(join(to, "cookies.json"), "utf8")).toBe("kept")
})

// 写す元と写す先が同じなら断る（実ブックを上書きしない）
test("copyBook refuses to copy a vault onto itself", () => {
  const dir = vault()
  writeFileSync(join(dir, "data.db"), "")
  expect(() => copyBook(dir, join(dir, "."))).toThrow()
})

// 立っていなければ down、作れた HEAD が無いか頼まれたコミットを含まなければ not-yet、含めば in
test("hasOf answers whether the commit is in the integration server", () => {
  expect(hasOf(false, "abc", () => true)).toBe("down")
  expect(hasOf(true, "", () => true)).toBe("not-yet")
  expect(hasOf(true, "abc", () => false)).toBe("not-yet")
  expect(hasOf(true, "abc", b => b === "abc")).toBe("in")
  expect(hasLine("in", "http://127.0.0.1:5301/", "/h")).toContain("http://127.0.0.1:5301/")
})
