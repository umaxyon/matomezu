// アセット（画像のバイト列。ホストがブックのデータとは別に、中身の sha256 を id にして持つ）を、ホストに置く・読む口のフック（base の ui.tsx が出す）
import type { AssetPut } from "../../../core/assets"
import { useInstance } from "../../../ui/store-context"

// 画像のバイト列をホストのアセットの置き場に置く関数（アクションの外。答えの id をページが指す）。ホストが無いか、頼めなければ投げる
export function useImportAsset(): (bytes: Blob) => Promise<AssetPut> {
  return useInstance().putAsset
}

// アセット id の中身を読む URL を返す関数（ホストの無い窓では NO_ASSET_URL）
export function useAssetUrl(): (id: string) => string {
  return useInstance().assetUrl
}

// プラグインが配るファイルを読む URL を返す関数（プラグインの id と、そのプラグインのファイルの中の道から。配れなければ NO_PLUGIN_FILE_URL）
export function usePluginFileUrl(): (plugin: string, path: string) => string {
  return useInstance().pluginFileUrl
}

// プラグインが配る JSON のファイルの中身を読む関数（同じファイルは 1 度だけ読む。形は読む側が確かめる）。配れないか読めなければ投げる
export function useReadPluginFile(): (plugin: string, path: string) => Promise<unknown> {
  return useInstance().readPluginFile
}
