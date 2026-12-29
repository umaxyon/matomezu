package server

// エンジンが、アクションを行う間と AI に見せる間に、ホストのデータを引く口（hubSource）

import (
	"encoding/json"
	"maps"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/storage"
)

// hubSource は、アクションを行っている間と AI に見せる間にエンジンがレコードとページを引く口（engine.Source）。置き場所から引き、条件は索引キーの列で絞る
// （中身を開けずに探す。索引キーだけを読むなら、中身は置き場所からも読まない）。Perform が h.mu を持ったまま呼ぶ
type hubSource struct{ h *Hub }

func (s hubSource) Record(subject, id string) (json.RawMessage, bool) {
	r, err := s.h.store.Record(subject, id)
	if err != nil || r == nil {
		return nil, false
	}
	return r.Body, true
}

// HasRecord は、種類 subject の id のレコードが在るか（h.mu を持って呼ばれる）
func (s hubSource) HasRecord(subject, id string) bool {
	_, ok := s.h.recordTables[subject][id]
	return ok
}

// settleSource は、書庫を整える間にエンジンが引く口。今の定義と違う版で書いて使わないレコードも、在ると答える（そのレコードのブックを完全に消させない）
type settleSource struct{ hubSource }

func (s settleSource) HasRecord(subject, id string) bool {
	return s.hubSource.HasRecord(subject, id) || s.h.hiddenRecords[recordKey{subject, id}]
}

// HasAsset は、アセット id がこのホストに在るか（引けなかったときは在るとする。確かめられない書き込みを止めない）
func (s hubSource) HasAsset(id string) bool {
	has, err := s.h.store.HasAsset(id)
	return err != nil || has
}

// HasCarryFile は、運搬ファイル id がこのホストに在るか（引けなかったときは在るとする）
func (s hubSource) HasCarryFile(id string) bool {
	has, err := s.h.store.HasCarryFile(id)
	return err != nil || has
}

// CarryFile は、運搬ファイル id の中身（無い・引けなければ空）
func (s hubSource) CarryFile(id string) string {
	f, err := s.h.store.CarryFile(id)
	if err != nil || f == nil {
		return ""
	}
	return string(f.Bytes)
}

// Page は、書庫のページ id の本文（h.mu を持って呼ばれる）
func (s hubSource) Page(id string) (json.RawMessage, bool) {
	r, ok := s.h.pages[id]
	if !ok {
		return nil, false
	}
	return r.body, true
}

// Annotations は、全部のページのアノテーション（読めない物のフォルダの中のページも。h.mu を持って呼ばれる）
func (s hubSource) Annotations() map[string]json.RawMessage {
	return maps.Clone(s.h.annotations)
}

// RecordAnnotations は、レコード 1 件のアノテーション（h.mu を持って呼ばれる）
func (s hubSource) RecordAnnotations(subject, id string) json.RawMessage {
	return s.h.recordAnnotations[storage.RecordKey{Subject: subject, Record: id}]
}

// AllRecordAnnotations は、アノテーションの有るレコードの全部（h.mu を持って呼ばれる）
func (s hubSource) AllRecordAnnotations() []engine.RecordAnnotations {
	out := make([]engine.RecordAnnotations, 0, len(s.h.recordAnnotations))
	for k, body := range s.h.recordAnnotations {
		out = append(out, engine.RecordAnnotations{Subject: k.Subject, ID: k.Record, Annotations: body})
	}
	return out
}

// BookAnnotations は、ブックかブックの外のバインダ 1 つのアノテーション（h.mu を持って呼ばれる）
func (s hubSource) BookAnnotations(id string) json.RawMessage {
	return s.h.bookAnnotations[id]
}

// AllBookAnnotations は、アノテーションの有るブック・ブックの外のバインダの全部（h.mu を持って呼ばれる）
func (s hubSource) AllBookAnnotations() map[string]json.RawMessage {
	return maps.Clone(s.h.bookAnnotations)
}

// sourceCond は engine.js が渡す条件 1 つ（{key, eq}・{key, lt}・{key, gt}・{key, is}）
type sourceCond struct {
	Key string `json:"key"`
	Eq  any    `json:"eq"`
	Lt  any    `json:"lt"`
	Gt  any    `json:"gt"`
	Is  string `json:"is"`
}

func (s hubSource) Find(subject string, where json.RawMessage, keysOnly bool) map[string]engine.SourceFound {
	out := map[string]engine.SourceFound{}
	var conds []sourceCond
	if err := json.Unmarshal(where, &conds); err != nil {
		return out
	}
	q := storage.Query{KeysOnly: keysOnly}
	for _, c := range conds {
		switch {
		case c.Is != "":
			q.Where = append(q.Where, storage.Cond{Key: c.Key, Op: c.Is})
		case c.Eq != nil:
			q.Where = append(q.Where, storage.Cond{Key: c.Key, Op: "eq", Value: c.Eq})
		case c.Lt != nil:
			q.Where = append(q.Where, storage.Cond{Key: c.Key, Op: "lt", Value: c.Lt})
		case c.Gt != nil:
			q.Where = append(q.Where, storage.Cond{Key: c.Key, Op: "gt", Value: c.Gt})
		}
	}
	found, err := s.h.store.Find(subject, q)
	if err != nil {
		return out
	}
	for _, f := range found {
		out[f.ID] = engine.SourceFound{Record: f.Body, Keys: f.Keys}
	}
	return out
}
