package engine

// アーカイブの範囲: 元のレコードと、それを完全に消すと同じ書き込みで一緒に消える物（core/archive.ts の archiveScope）

import (
	"encoding/json"
	"errors"
)

// ErrNotArchived は、種類がアーカイブの元にならないこと（定義が archive を書いていない）
var ErrNotArchived = errors.New("an archive is not made of the records of this subject")

// ArchiveScope は、アーカイブに入る物の id: レコード（元のレコードが先）・バックヤードのブック（印・並びの workKey・ブックの id）・ブックの中のページとフォルダ（ブックそれ自身も Folders に入る）
type ArchiveScope struct {
	Records []WorkKey     `json:"records"`
	Books   []ArchiveBook `json:"books"`
	Pages   []string      `json:"pages"`
	Folders []string      `json:"folders"`
}

// ArchiveBook は、アーカイブに入るバックヤードのブック 1 つ（印 Backyard の並びの、WorkKey を持つブック Book）
type ArchiveBook struct {
	Backyard string  `json:"backyard"`
	WorkKey  WorkKey `json:"workKey"`
	Book     string  `json:"book"`
}

// ArchiveScope は、フォルダの行の全部 folders から、種類 subject の id のレコードのアーカイブの範囲を組む（src からレコードを引く）。元のレコードが無ければ found が false。種類がアーカイブの元にならなければ ErrNotArchived
func (e *Engine) ArchiveScope(folders []json.RawMessage, subject, id string, src Source) (out ArchiveScope, found bool, err error) {
	f, err := json.Marshal(append([]json.RawMessage{}, folders...))
	if err != nil {
		return out, false, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	var got struct {
		ArchiveScope
		None        bool `json:"none"`
		NotArchived bool `json:"notArchived"`
	}
	if err = json.Unmarshal([]byte(e.archiveScope(string(f), subject, id)), &got); err != nil {
		return out, false, err
	}
	if got.NotArchived {
		return out, false, ErrNotArchived
	}
	return got.ArchiveScope, !got.None, nil
}
