// 押してもサイドパネル・ブックの横の書庫のスクリーンを閉じない、重なって出る物（ダイアログ・メニュー・右プレスメニュー・トースト）のセレクタ。
// ネイティブの dialog 要素は role を書かないので、要素名でも拾う。右プレスメニューは道具の並び（role=toolbar）なので、印 data-picker で拾う
export const POPUP_KEEPS = "[role=dialog], dialog, [role=menu], [data-picker], [role=status], [role=alert]"
