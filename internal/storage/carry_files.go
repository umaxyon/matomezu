package storage

// 運搬ファイル: 郵便添付の中身を 1 つにまとめたファイルを、中身で決まる id（sha256）で持つ置き場。アセットとは別に持ち、書き換えない。
// 中を解釈しない（中の物が指すアセットの id は、置く側が渡す）

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// CarryFile は、運搬ファイル 1 つ（Assets は中の物が指すアセットの id。Bytes は中身。CreatedAt は初めて置いた時刻）
type CarryFile struct {
	ID        string
	Assets    []string
	Bytes     []byte
	CreatedAt string
}

func (s *sqlStorage) PutCarryFile(f CarryFile) error {
	assets, err := json.Marshal(append([]string{}, f.Assets...))
	if err != nil {
		return err
	}
	_, err = s.db.Exec(`INSERT INTO carry_files (id, assets, bytes, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`,
		f.ID, string(assets), f.Bytes, f.CreatedAt)
	return err
}

func (s *sqlStorage) CarryFile(id string) (*CarryFile, error) {
	f := CarryFile{ID: id}
	var assets string
	err := s.db.QueryRow(`SELECT assets, bytes, created_at FROM carry_files WHERE id = ?`, id).Scan(&assets, &f.Bytes, &f.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &f, json.Unmarshal([]byte(assets), &f.Assets)
}

func (s *sqlStorage) HasCarryFile(id string) (bool, error) {
	var one int
	err := s.db.QueryRow(`SELECT 1 FROM carry_files WHERE id = ?`, id).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

func (s *sqlStorage) AssetsOfCarryFile(id string) ([]string, error) {
	var assets string
	err := s.db.QueryRow(`SELECT assets FROM carry_files WHERE id = ?`, id).Scan(&assets)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var ids []string
	err = json.Unmarshal([]byte(assets), &ids)
	return ids, err
}

func (s *sqlStorage) CarryFileAssets() (map[string][]string, error) {
	rows, err := s.db.Query(`SELECT id, assets FROM carry_files`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]string{}
	for rows.Next() {
		var id, assets string
		if err := rows.Scan(&id, &assets); err != nil {
			return nil, err
		}
		var ids []string
		if err := json.Unmarshal([]byte(assets), &ids); err != nil {
			return nil, err
		}
		out[id] = ids
	}
	return out, rows.Err()
}

func (s *sqlStorage) RemoveCarryFiles(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	return s.apply(func(tx *txn) error {
		args := make([]any, len(ids))
		for i, id := range ids {
			args[i] = id
		}
		_, err := tx.Exec(`DELETE FROM carry_files WHERE id IN (?`+strings.Repeat(", ?", len(ids)-1)+`)`, args...)
		return err
	})
}
