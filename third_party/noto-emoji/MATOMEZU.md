# Noto Emoji の写し

絵文字の絵柄のセット「Noto」の画像。googlefonts/noto-emoji のタグ `v2026-09-24-unicode18_0`（コミット e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e、Emoji 18.0）から写した。手は入れていない。

- `svg/`: 上流の `2D/svg/` の `emoji_u*.svg`。ライセンスは Apache License 2.0（`LICENSE`）
- `flags/`: 上流の `third_party/region-flags/waved-svg/`（国と地域の旗。地域指標の 2 つ組とタグの並び）。著作権の扱いは `flags/LICENSE`（配布物の `THIRD-PARTY.txt` では「Region flags」）を参照。

ファイル名は `emoji_u` と、絵文字の符号を 16 進（4 桁以上の小文字）で `_` でつないだ物。異体字セレクタ FE0F は名前に入れない。

## 旗の画像について

上流の説明によると、Wikipedia から取得した旗の画像は、パブリックドメインか、その他の理由で著作権の保護対象外です。ただし、一部の画像にはパブリックドメインとの明記がないか、特定の国の法律に基づいてその国内でパブリックドメインとされています。

この説明は、すべての国で同じ扱いになることを保証するものではありません。著作権とは別に、国や機関の規定により、旗を商標や広告などに使うことが制限される場合があります。

## 版を上げるとき

上流の新しいタグの `2D/svg/` と `third_party/region-flags/waved-svg/` で、`svg/` と `flags/` を丸ごと置き換え、上のタグとコミットを書き直す。
