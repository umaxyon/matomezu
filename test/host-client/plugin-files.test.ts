// プラグインが配るファイル（host-client/plugin-files.ts）: ビルトインプラグインのファイルの URL と、JSON のファイルを 1 度だけ読んで覚える読み手

import { expect, test } from "bun:test"
import { builtinFileUrl, pluginFileReader } from "../../web/src/host-client/plugin-files"

test("同じファイルは 1 度だけ読む。読めなかったら覚えず、次に読み直す。配れないファイルは読みに行かずに E423", async () => {
  const asked: string[] = []
  let status = 500
  const read = pluginFileReader(builtinFileUrl, async url => {
    asked.push(url)
    return new Response(JSON.stringify({ ok: true }), { status })
  })
  await expect(read("@matomezu/emoji", "data.json")).rejects.toThrow("E424")
  status = 200
  expect(await read("@matomezu/emoji", "data.json")).toEqual({ ok: true })
  expect(await read("@matomezu/emoji", "data.json")).toEqual({ ok: true })
  expect(asked).toEqual(["files/emoji/data.json", "files/emoji/data.json"])
  await expect(read("someone-else", "data.json")).rejects.toThrow("E423")
  expect(asked).toHaveLength(2)
})
