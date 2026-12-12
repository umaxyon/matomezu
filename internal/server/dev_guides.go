//go:build !embed

// 開発用の指針の差し替え: 描き方の指針を比べる道具（scripts/eval-drawing.ts）が、試しの常駐の actions に見せるページのタイプの指針を、ファイルで差し替える。
// リリースの実行ファイル（ビルドタグ embed）には入らない（dev_guides_off.go の空の物）。

package server

import (
	"encoding/json"
	"os"
)

// devGuidesEnv は、差し替えのファイルの場所を渡す環境変数。ファイルは {"<ページのタイプの id>": {"guide": "...", "index": "..."}}:
// guide はそのタイプの全文の drawingGuide に、index は目次のそのタイプの drawingGuide に置く（無い物は置かない。空の文字は消す）。
// actions のたびに読むので、常駐を立て直さずに差し替えられる
const devGuidesEnv = "MATOMEZU_DEV_GUIDES"

type devGuide struct {
	Guide *string `json:"guide"`
	Index *string `json:"index"`
}

// devGuidesFile は、差し替えのファイルの場所（無ければ空）
func devGuidesFile() string { return os.Getenv(devGuidesEnv) }

// withDevGuides は、actions が返す物 out（目次か全文）のページのタイプに、差し替えのファイル path の指針を置いた物。path が空・読めないときは out のまま
// （比べる道具は、差し込んだ文が actions に載ったかを自分で確かめる）
func withDevGuides(out json.RawMessage, path string) json.RawMessage {
	if path == "" {
		return out
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return out
	}
	var guides map[string]devGuide
	if json.Unmarshal(raw, &guides) != nil {
		return out
	}
	var whole map[string]json.RawMessage
	if json.Unmarshal(out, &whole) != nil {
		return out
	}
	put := func(list json.RawMessage, pick func(devGuide) *string) json.RawMessage {
		var types []map[string]any
		if json.Unmarshal(list, &types) != nil {
			return list
		}
		for _, t := range types {
			id, _ := t["id"].(string)
			g, ok := guides[id]
			if !ok || pick(g) == nil {
				continue
			}
			if *pick(g) == "" {
				delete(t, "drawingGuide")
			} else {
				t["drawingGuide"] = *pick(g)
			}
		}
		done, err := json.Marshal(types)
		if err != nil {
			return list
		}
		return done
	}
	if list, ok := whole["pageTypes"]; ok {
		whole["pageTypes"] = put(list, func(g devGuide) *string { return g.Guide })
	}
	if rawIndex, ok := whole[indexKey]; ok {
		var index map[string]json.RawMessage
		if json.Unmarshal(rawIndex, &index) == nil {
			if list, ok := index["pageTypes"]; ok {
				index["pageTypes"] = put(list, func(g devGuide) *string { return g.Index })
				if done, err := json.Marshal(index); err == nil {
					whole[indexKey] = done
				}
			}
		}
	}
	done, err := json.Marshal(whole)
	if err != nil {
		return out
	}
	return done
}

// indexKey は、actions の目次の名前（engine の aiIndexKey と同じ）
const indexKey = "index"
