package engine

import "encoding/json"

type CatalogPlan struct {
	Lang string
	Runs []struct{ Action, Value, Provider string }
}

// CatalogRuns は起動・台帳・言語設定の変更で常駐が行う操作。引数と本文を外から受け取らない。
func (e *Engine) CatalogRuns(settings json.RawMessage, fallback string) (out CatalogPlan, err error) {
	defer e.lockTimed(&err)()
	err = json.Unmarshal([]byte(e.catalogRuns(string(settings), fallback)), &out)
	return out, err
}

type CatalogIndex struct {
	Hidden    map[string]bool
	Providers map[string]string
}

func (e *Engine) CatalogBooks(rows []json.RawMessage) (out CatalogIndex, err error) {
	body, err := json.Marshal(rows)
	if err != nil {
		return out, err
	}
	defer e.lock(&err)()
	err = json.Unmarshal([]byte(e.catalogRows(string(body), "")), &out)
	return out, err
}

// RemovedCatalogBooks は取り外す配布元の原本と、書庫のエントリに結び付いたレコードなどの変更。
func (e *Engine) RemovedCatalogBooks(rows []json.RawMessage, plugin string, src Source) (out Output, err error) {
	body, err := json.Marshal(rows)
	if err != nil {
		return out, err
	}
	defer e.lock(&err)()
	e.source = src
	defer func() { e.source = nil }()
	err = json.Unmarshal([]byte(e.catalogRows(string(body), plugin)), &out)
	return out, err
}
