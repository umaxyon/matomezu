package storage

// アセット: 画像のバイト列を、中身で決まる id（sha256）で持つ置き場。ブックのデータではなく、書き換えない。
// 中を解釈しない（種類・幅・高さは、置く側が見分けて渡す）

import (
	"database/sql"
	"errors"
	"strings"
)

// Asset は、アセット 1 つ（Bytes は中身。CreatedAt は初めて置いた時刻）
type Asset struct {
	ID        string
	Mime      string
	Width     int
	Height    int
	Bytes     []byte
	CreatedAt string
}

func (s *sqlStorage) PutAsset(a Asset) error {
	_, err := s.db.Exec(`INSERT INTO assets (id, mime, width, height, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		a.ID, a.Mime, a.Width, a.Height, a.Bytes, a.CreatedAt)
	return err
}

func (s *sqlStorage) Asset(id string) (*Asset, error) {
	a := Asset{ID: id}
	err := s.db.QueryRow(`SELECT mime, width, height, bytes, created_at FROM assets WHERE id = ?`, id).
		Scan(&a.Mime, &a.Width, &a.Height, &a.Bytes, &a.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func (s *sqlStorage) HasAsset(id string) (bool, error) {
	var one int
	err := s.db.QueryRow(`SELECT 1 FROM assets WHERE id = ?`, id).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func (s *sqlStorage) AssetIDs() ([]string, error) {
	rows, err := s.db.Query(`SELECT id FROM assets ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func (s *sqlStorage) RemoveAssets(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	return s.apply(func(tx *txn) error {
		args := make([]any, len(ids))
		for i, id := range ids {
			args[i] = id
		}
		_, err := tx.Exec(`DELETE FROM assets WHERE id IN (?`+strings.Repeat(", ?", len(ids)-1)+`)`, args...)
		return err
	})
}
