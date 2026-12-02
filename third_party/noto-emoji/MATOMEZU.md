# Noto Emoji の写し

絵文字の絵柄のセット「Noto」の画像。googlefonts/noto-emoji のタグ `v2026-09-24-unicode18_0`（コミット e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e、Emoji 18.0）から写した。手は入れていない。

- `svg/`: 上流の `2D/svg/` の `emoji_u*.svg`。ライセンスは Apache License 2.0（`LICENSE`）
- `flags/`: 上流の `third_party/region-flags/waved-svg/`（国と地域の旗。地域指標の 2 つ組とタグの並び）。パブリックドメイン（`flags/LICENSE`）

ファイル名は `emoji_u` と、絵文字の符号を 16 進（4 桁以上の小文字）で `_` でつないだ物。異体字セレクタ FE0F は名前に入れない。

## 版を上げるとき

上流の新しいタグの `2D/svg/` と `third_party/region-flags/waved-svg/` で、`svg/` と `flags/` を丸ごと置き換え、上のタグとコミットを書き直す。
