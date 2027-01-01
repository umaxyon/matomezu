package agentio

import (
	"fmt"
	"path/filepath"
	"slices"
)

// JSONList は、利用者の JSON 設定のファイル Path の中の、1 つの並び。Keys は、並びを持つ所までの項目の名前と、並びの名前
type JSONList struct {
	Path string
	Keys []string
}

// Missing は、並びに無い、entries の項目（設定が無ければ全部。読めないか知らない形なら誤り）
func (l JSONList) Missing(entries []string) ([]string, error) {
	_, _, have, err := l.read()
	if err != nil {
		return nil, err
	}
	return missingEntries(have, entries), nil
}

// Has は、並びに、match に当たる文字の項目があるか（読めないか知らない形なら誤り）
func (l JSONList) Has(match func(string) bool) (bool, error) {
	_, _, have, err := l.read()
	return slices.ContainsFunc(have, matchText(match)), err
}

// Add は、設定を読み直して、entries の足りない項目を末尾に足す（ほかの項目はそのまま。読めないか知らない形なら、書かずに誤り）
func (l JSONList) Add(entries []string) error {
	settings, holder, have, err := l.read()
	if err != nil {
		return err
	}
	for _, e := range missingEntries(have, entries) {
		have = append(have, e)
	}
	holder[l.name()] = have
	return l.write(settings)
}

// Remove は、match に当たる文字の項目だけを消し、消したかを返す（無ければ書かない。読めないか知らない形なら、書かずに誤り）
func (l JSONList) Remove(match func(string) bool) (bool, error) {
	settings, holder, have, err := l.read()
	if err != nil {
		return false, err
	}
	kept := slices.DeleteFunc(slices.Clone(have), matchText(match))
	if len(kept) == len(have) {
		return false, nil
	}
	holder[l.name()] = kept
	return true, l.write(settings)
}

func matchText(match func(string) bool) func(any) bool {
	return func(e any) bool {
		s, ok := e.(string)
		return ok && match(s)
	}
}

func missingEntries(have []any, entries []string) []string {
	var missing []string
	for _, e := range entries {
		if !slices.Contains(have, any(e)) {
			missing = append(missing, e)
		}
	}
	return missing
}

func (l JSONList) name() string { return l.Keys[len(l.Keys)-1] }

// read は、設定の全体・並びを持つ所・並びを読む（無い所は空で作る）
func (l JSONList) read() (settings, holder map[string]any, list []any, err error) {
	settings, err = ReadJSONObject(l.Path)
	if err != nil {
		return nil, nil, nil, err
	}
	holder = settings
	for _, k := range l.Keys[:len(l.Keys)-1] {
		next, ok := holder[k].(map[string]any)
		if !ok {
			if holder[k] != nil {
				return nil, nil, nil, fmt.Errorf("%s is not an object", k)
			}
			next = map[string]any{}
			holder[k] = next
		}
		holder = next
	}
	list, ok := holder[l.name()].([]any)
	if !ok && holder[l.name()] != nil {
		return nil, nil, nil, fmt.Errorf("%s is not a list", l.name())
	}
	return settings, holder, list, nil
}

// write は、設定を一時ファイルに書いてから置き換える（アプリが書きかけを読まないように）。前からあるファイルの権限を保ち、シンボリックリンクなら先を置き換える
func (l JSONList) write(settings map[string]any) error {
	return WriteJSONObject(l.Path, settings, filepath.Base(l.Path)+".matomezu-*")
}
