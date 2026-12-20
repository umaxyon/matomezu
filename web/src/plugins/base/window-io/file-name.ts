// ダウンロードで落とすファイルの名前

// 名前 name の、ファイルの名前に使えない字（Windows）を _ に替える
export const safeFileName = (name: string): string => name.replaceAll(/[\\/:*?"<>|]/g, "_")
