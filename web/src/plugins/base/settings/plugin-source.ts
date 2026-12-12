// 窓に落とされた追加プラグインの入れる元を、常駐へ送る zip にする: 落とされた物が zip ならそのまま、フォルダなら中のファイルを縮めない zip に包む。
// フォルダの中の、入れるときに写さない物（. で始まる物と node_modules。常駐の plugin.Skipped と同じ）は読まない（大きな依存のパッケージを送らないため）

import { type ZipEntry, zipStored } from "../../../core/zip"

// 写さない物の名前
const skipped = (name: string) => name === "node_modules" || name.startsWith(".")

// zip のファイルか（名前の末尾か種類で見る）
export const isZipFile = (file: File) =>
  file.name.toLowerCase().endsWith(".zip") ||
  file.type === "application/zip" ||
  file.type === "application/x-zip-compressed"

const entriesOf = (dir: FileSystemDirectoryEntry) =>
  new Promise<FileSystemEntry[]>((resolve, reject) => {
    const reader = dir.createReader()
    const all: FileSystemEntry[] = []
    // readEntries は一度に全部を返さないので、空が返るまで読む
    const next = () =>
      reader.readEntries(batch => {
        if (batch.length === 0) resolve(all)
        else {
          all.push(...batch)
          next()
        }
      }, reject)
    next()
  })

const fileOf = (entry: FileSystemFileEntry) => new Promise<File>((resolve, reject) => entry.file(resolve, reject))

// フォルダ dir の中のファイルを、dir の名前から始まる道で集める
const filesIn = async (dir: FileSystemDirectoryEntry, at: string, out: ZipEntry[]) => {
  for (const entry of await entriesOf(dir)) {
    if (skipped(entry.name)) continue
    const path = `${at}/${entry.name}`
    if (entry.isDirectory) await filesIn(entry as FileSystemDirectoryEntry, path, out)
    else if (entry.isFile)
      out.push({ path, data: new Uint8Array(await (await fileOf(entry as FileSystemFileEntry)).arrayBuffer()) })
  }
}

// 落とされた物 1 つを、常駐へ送る zip にする（フォルダでも zip でもなければ undefined）
export async function droppedPluginZip(items: DataTransferItemList): Promise<Blob | undefined> {
  const item = items[0]
  if (item?.kind !== "file") return undefined
  const entry = item.webkitGetAsEntry()
  if (entry?.isDirectory) {
    const files: ZipEntry[] = []
    await filesIn(entry as FileSystemDirectoryEntry, entry.name, files)
    return new Blob([zipStored(files)])
  }
  const file = item.getAsFile()
  return file && isZipFile(file) ? file : undefined
}
