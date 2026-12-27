package server

// 大きな答えの JSON を、丸ごとメモリに組まずに、並びと表の要素ごとに書き出す

import (
	"bufio"
	"encoding"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"slices"
	"strings"
)

// writeJSONInParts は、writeJSON と同じ文字を、要素ごとに書き出す（読み込みのデータのように、保管庫の全部を載せる答えに使う）
func writeJSONInParts(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	b := bufio.NewWriterSize(w, 64<<10)
	if encodeParts(b, reflect.ValueOf(v)) == nil {
		_ = b.WriteByte('\n')
	}
	_ = b.Flush()
}

var (
	jsonMarshaler = reflect.TypeFor[json.Marshaler]()
	textMarshaler = reflect.TypeFor[encoding.TextMarshaler]()
)

// encodeParts は、v を encoding/json と同じ文字で書く。並びと、キーが文字列の表は中へ入り、ほかは 1 つずつ json.Marshal に任せる
func encodeParts(w *bufio.Writer, v reflect.Value) error {
	if v.Kind() == reflect.Interface && !v.IsNil() {
		return encodeParts(w, v.Elem())
	}
	if v.IsValid() && !v.Type().Implements(jsonMarshaler) && !v.Type().Implements(textMarshaler) {
		switch {
		case v.Kind() == reflect.Slice && !v.IsNil() && v.Type().Elem().Kind() != reflect.Uint8:
			return encodeList(w, '[', ']', v.Len(), func(i int) error { return encodeParts(w, v.Index(i)) })
		case v.Kind() == reflect.Map && !v.IsNil() && v.Type().Key() == reflect.TypeFor[string]():
			keys := v.MapKeys()
			slices.SortFunc(keys, func(a, b reflect.Value) int { return strings.Compare(a.String(), b.String()) })
			return encodeList(w, '{', '}', len(keys), func(i int) error {
				if err := encodeWhole(w, keys[i].String()); err != nil {
					return err
				}
				_ = w.WriteByte(':')
				return encodeParts(w, v.MapIndex(keys[i]))
			})
		}
	}
	if !v.IsValid() {
		return encodeWhole(w, nil)
	}
	return encodeWhole(w, v.Interface())
}

// encodeList は、n 個の要素を , で区切り、start と end で囲んで書く
func encodeList(w *bufio.Writer, start, end byte, n int, item func(i int) error) error {
	_ = w.WriteByte(start)
	for i := range n {
		if i > 0 {
			_ = w.WriteByte(',')
		}
		if err := item(i); err != nil {
			return err
		}
	}
	return w.WriteByte(end)
}

func encodeWhole(w io.Writer, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = w.Write(b)
	return err
}
