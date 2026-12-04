// 署名を作る所（sigSize・sign）は、Go の cmd/internal/codesign（go1.27.4）を元に書いた。その許諾文:
//
// Copyright 2020 The Go Authors. All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are
// met:
//
//    * Redistributions of source code must retain the above copyright
// notice, this list of conditions and the following disclaimer.
//    * Redistributions in binary form must reproduce the above
// copyright notice, this list of conditions and the following disclaimer
// in the documentation and/or other materials provided with the
// distribution.
//    * Neither the name of Google LLC nor the names of its
// contributors may be used to endorse or promote products derived from
// this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
// "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
// LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
// A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
// OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
// SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
// LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
// DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
// THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
// OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

// macsign は、ビルドの時だけ使う道具: Go のリンカが作った Mac の実行ファイルを、別の識別子で ad-hoc 署名し直す。
//
//	go run ./cmd/macsign -id <識別子> <実行ファイル>...
//
// Go のリンカは識別子を "a.out" に固める（Intel の Mac 向けには署名しない）。macOS のアプリケーションファイアウォールは、ad-hoc 署名の実行ファイルも
// 署名の識別子ごとに 1 行で扱うので、そのままだとほかの Go の道具と同じ行に巻き込まれる。Mac の codesign はほかの OS に無いので、クロスビルドでも付け直せるよう自前で持つ。
// 署名の作りは Go の cmd/internal/codesign と同じ（ld64 と同じ ad-hoc 署名。元にしたことと許諾文はこのファイルの頭）。
// 署名はファイルの末尾にあるので、識別子が変わって大きさが変わっても、LC_CODE_SIGNATURE と __LINKEDIT の大きさを直して末尾を書き直すだけで済む。
// 署名の無い物（Intel の Mac 向け）は、ロードコマンドの後ろの空きに LC_CODE_SIGNATURE を足し、__LINKEDIT の末尾に署名を置く
package main

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
)

const (
	pageSizeBits = 12
	pageSize     = 1 << pageSizeBits
	hashSize     = sha256.Size

	csmagicEmbeddedSignature = 0xfade0cc0
	csmagicCodeDirectory     = 0xfade0c02
	csslotCodeDirectory      = 0
	csHashtypeSHA256         = 2
	csExecsegMainBinary      = 0x1

	superBlobSize     = 3 * 4
	blobSize          = 2 * 4
	codeDirectorySize = 13*4 + 4 + 4*8

	lcSegment64        = 0x19
	lcCodeSignature    = 0x1d
	machHeader64Size   = 32
	linkeditDataSize   = 16 // LC_CODE_SIGNATURE（linkedit_data_command）の大きさ
	section64Size      = 80
	segmentCommandSize = 72
	signatureAlign     = 16 // 署名を置く所の揃え（ld64 と同じ）
)

func main() {
	id := flag.String("id", "", "the code signature identifier")
	flag.Parse()
	if *id == "" || flag.NArg() == 0 {
		fmt.Fprintln(os.Stderr, "usage: go run ./cmd/macsign -id <identifier> <executable>...")
		os.Exit(2)
	}
	for _, path := range flag.Args() {
		if err := resignFile(path, *id); err != nil {
			fmt.Fprintf(os.Stderr, "macsign: %s: %v\n", path, err)
			os.Exit(1)
		}
	}
}

// resignFile は、path の実行ファイルを識別子 id で署名し直し、読み直した識別子が id でなければ失敗にする（ファイルは入れ替えで書く）
func resignFile(path, id string) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	signed, err := resign(b, id)
	if err != nil {
		return err
	}
	if got, ok := ident(signed); !ok || got != id {
		return fmt.Errorf("signed with %q, not %q", got, id)
	}
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".macsign-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(signed); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), info.Mode().Perm()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// sigSize は、中身の大きさ codeSize の物を識別子 id で署名したときの署名の大きさ
func sigSize(codeSize int64, id string) int64 {
	nhashes := (codeSize + pageSize - 1) / pageSize
	hashOff := int64(codeDirectorySize) + int64(len(id)+1)
	return int64(superBlobSize+blobSize) + hashOff + nhashes*hashSize
}

// sign は、data（署名の前までの中身）の ad-hoc 署名を作る
func sign(data []byte, id string, textOff, textSize int64, isMain bool) []byte {
	codeSize := int64(len(data))
	nhashes := (codeSize + pageSize - 1) / pageSize
	idOff := int64(codeDirectorySize)
	hashOff := idOff + int64(len(id)+1)
	sz := sigSize(codeSize, id)
	var flags uint64
	if isMain {
		flags = csExecsegMainBinary
	}
	out := make([]byte, 0, sz)
	be32 := func(x uint32) { out = binary.BigEndian.AppendUint32(out, x) }
	be64 := func(x uint64) { out = binary.BigEndian.AppendUint64(out, x) }
	// SuperBlob と、CodeDirectory を指す Blob
	be32(csmagicEmbeddedSignature)
	be32(uint32(sz))
	be32(1)
	be32(csslotCodeDirectory)
	be32(superBlobSize + blobSize)
	// CodeDirectory
	be32(csmagicCodeDirectory)
	be32(uint32(sz) - (superBlobSize + blobSize))
	be32(0x20400) // version
	be32(0x20002) // adhoc | linkerSigned
	be32(uint32(hashOff))
	be32(uint32(idOff))
	be32(0) // nSpecialSlots
	be32(uint32(nhashes))
	be32(uint32(codeSize))
	out = append(out, hashSize, csHashtypeSHA256, 0, pageSizeBits)
	be32(0) // spare2
	be32(0) // scatterOffset
	be32(0) // teamOffset
	be32(0) // spare3
	be64(0) // codeLimit64
	be64(uint64(textOff))
	be64(uint64(textSize))
	be64(flags)
	out = append(out, id...)
	out = append(out, 0)
	for p := int64(0); p < codeSize; p += pageSize {
		h := sha256.Sum256(data[p:min(p+pageSize, codeSize)])
		out = append(out, h[:]...)
	}
	return out
}

// resign は、Go のリンカが作った 64 ビットの Mach-O の実行ファイル b（arm64 は ad-hoc 署名つき、amd64 は署名なし）を、
// 識別子 id で署名した物を返す（b は変えない）
func resign(b []byte, id string) ([]byte, error) {
	f, err := macho.NewFile(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	if f.Magic != macho.Magic64 || f.ByteOrder != binary.LittleEndian {
		return nil, errors.New("not a little-endian 64-bit Mach-O file")
	}
	var segAlign uint64 // セグメントの頁
	switch f.Cpu {
	case macho.CpuArm64:
		segAlign = 0x4000
	case macho.CpuAmd64:
		segAlign = 0x1000
	default:
		return nil, fmt.Errorf("unsupported CPU %v", f.Cpu)
	}
	order := binary.LittleEndian
	var sigCmd, linkedit, text int64 = -1, -1, -1
	firstSect := int64(len(b)) // 中身を持つ節のいちばん前（ロードコマンドを足せる空きの終わり）
	off := int64(machHeader64Size)
	for range f.Ncmd {
		if off+8 > int64(len(b)) {
			return nil, errors.New("broken load commands")
		}
		cmd, size := order.Uint32(b[off:]), order.Uint32(b[off+4:])
		if size < 8 || off+int64(size) > int64(len(b)) {
			return nil, errors.New("broken load commands")
		}
		switch cmd {
		case lcCodeSignature:
			sigCmd = off
		case lcSegment64:
			switch string(bytes.TrimRight(b[off+8:off+24], "\x00")) {
			case "__LINKEDIT":
				linkedit = off
			case "__TEXT":
				text = off
			}
			nsects := int64(order.Uint32(b[off+64:]))
			for s := range nsects {
				sect := off + segmentCommandSize + s*section64Size
				if sect+section64Size > off+int64(size) {
					return nil, errors.New("broken load commands")
				}
				if so := int64(order.Uint32(b[sect+48:])); so != 0 {
					firstSect = min(firstSect, so)
				}
			}
		}
		off += int64(size)
	}
	if linkedit < 0 || text < 0 {
		return nil, errors.New("no __LINKEDIT or __TEXT")
	}
	leOff, leVMSize := int64(order.Uint64(b[linkedit+40:])), order.Uint64(b[linkedit+32:])
	var out []byte
	var dataOff int64
	if sigCmd >= 0 {
		dataOff = int64(order.Uint32(b[sigCmd+8:]))
		if dataOff > int64(len(b)) || dataOff < leOff {
			return nil, fmt.Errorf("the code signature is at %d, outside the file", dataOff)
		}
		out = make([]byte, dataOff, dataOff+sigSize(dataOff, id))
		copy(out, b[:dataOff])
	} else {
		// 署名なし: __LINKEDIT がファイルの終わりまでであることと、ロードコマンドの後ろに LC_CODE_SIGNATURE の入る空きがあることを確かめる
		leEnd := leOff + int64(order.Uint64(b[linkedit+48:]))
		if leEnd != int64(len(b)) {
			return nil, errors.New("something follows __LINKEDIT")
		}
		cmdsEnd := int64(machHeader64Size) + int64(order.Uint32(b[20:]))
		if cmdsEnd != off {
			return nil, errors.New("broken load commands")
		}
		sigCmd = cmdsEnd
		if sigCmd+linkeditDataSize > firstSect || !allZero(b[sigCmd:sigCmd+linkeditDataSize]) {
			return nil, errors.New("no room for LC_CODE_SIGNATURE after the load commands")
		}
		dataOff = (leEnd + signatureAlign - 1) / signatureAlign * signatureAlign
		out = make([]byte, dataOff, dataOff+sigSize(dataOff, id))
		copy(out, b)
		order.PutUint32(out[sigCmd:], lcCodeSignature)
		order.PutUint32(out[sigCmd+4:], linkeditDataSize)
		order.PutUint32(out[sigCmd+8:], uint32(dataOff))
		order.PutUint32(out[16:], f.Ncmd+1)
		order.PutUint32(out[20:], order.Uint32(b[20:])+linkeditDataSize)
	}
	size := sigSize(dataOff, id)
	order.PutUint32(out[sigCmd+12:], uint32(size))
	leFileSize := uint64(dataOff + size - leOff)
	order.PutUint64(out[linkedit+48:], leFileSize)
	if leVMSize < leFileSize {
		order.PutUint64(out[linkedit+32:], (leFileSize+segAlign-1)/segAlign*segAlign)
	}
	textOff, textSize := int64(order.Uint64(b[text+40:])), int64(order.Uint64(b[text+48:]))
	return append(out, sign(out, id, textOff, textSize, f.Type == macho.TypeExec)...), nil
}

func allZero(b []byte) bool {
	for _, c := range b {
		if c != 0 {
			return false
		}
	}
	return true
}

// ident は、ad-hoc 署名した 64 ビットの Mach-O の実行ファイル b の署名の識別子（読めなければ偽）
func ident(b []byte) (string, bool) {
	f, err := macho.NewFile(bytes.NewReader(b))
	if err != nil {
		return "", false
	}
	for _, l := range f.Loads {
		raw := l.Raw()
		if len(raw) < 16 || f.ByteOrder.Uint32(raw) != lcCodeSignature {
			continue
		}
		dataOff := int(f.ByteOrder.Uint32(raw[8:]))
		cd := dataOff + superBlobSize + blobSize
		if cd+codeDirectorySize > len(b) {
			return "", false
		}
		idOff := cd + int(binary.BigEndian.Uint32(b[cd+20:]))
		if idOff >= len(b) {
			return "", false
		}
		end := bytes.IndexByte(b[idOff:], 0)
		if end < 0 {
			return "", false
		}
		return string(b[idOff : idOff+end]), true
	}
	return "", false
}
