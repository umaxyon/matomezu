// Package macsign は、Go のリンカが ad-hoc 署名した Mac の実行ファイルを、別の識別子で ad-hoc 署名し直す。
//
// Go のリンカは識別子を "a.out" に固める。macOS のアプリケーションファイアウォールは、ad-hoc 署名の実行ファイルも署名の識別子ごとに
// 1 行で扱うので、そのままだとほかの Go の道具と同じ行に巻き込まれる。Mac の codesign はほかの OS に無いので、クロスビルドでも付け直せるよう自前で持つ。
// 署名の作りは Go の cmd/internal/codesign（Copyright 2020 The Go Authors. BSD-style license）と同じ（ld64 と同じ ad-hoc 署名）。
// 署名はファイルの末尾にあるので、識別子が変わって大きさが変わっても、LC_CODE_SIGNATURE と __LINKEDIT の大きさを直して末尾を書き直すだけで済む
package macsign

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"errors"
	"fmt"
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

	lcSegment64      = 0x19
	lcCodeSignature  = 0x1d
	machHeader64Size = 32
)

// Size は、中身の大きさ codeSize の物を識別子 id で署名したときの署名の大きさ
func Size(codeSize int64, id string) int64 {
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
	sz := Size(codeSize, id)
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

// Resign は、ad-hoc 署名した 64 ビットの Mach-O の実行ファイル b を、識別子 id で署名し直した物を返す（b は変えない）
func Resign(b []byte, id string) ([]byte, error) {
	f, err := macho.NewFile(bytes.NewReader(b))
	if err != nil {
		return nil, err
	}
	if f.Magic != macho.Magic64 || f.ByteOrder != binary.LittleEndian {
		return nil, errors.New("not a little-endian 64-bit Mach-O file")
	}
	order := binary.LittleEndian
	var sigCmd, linkedit, text int64 = -1, -1, -1
	off := int64(machHeader64Size)
	for range f.Ncmd {
		if off+8 > int64(len(b)) {
			return nil, errors.New("broken load commands")
		}
		cmd, size := order.Uint32(b[off:]), order.Uint32(b[off+4:])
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
		}
		off += int64(size)
	}
	if sigCmd < 0 || linkedit < 0 || text < 0 {
		return nil, errors.New("no code signature, __LINKEDIT or __TEXT")
	}
	dataOff := int64(order.Uint32(b[sigCmd+8:]))
	leOff, leVMSize := int64(order.Uint64(b[linkedit+40:])), order.Uint64(b[linkedit+32:])
	if dataOff > int64(len(b)) || dataOff < leOff {
		return nil, fmt.Errorf("the code signature is at %d, outside the file", dataOff)
	}
	size := Size(dataOff, id)
	out := make([]byte, dataOff, dataOff+size)
	copy(out, b[:dataOff])
	order.PutUint32(out[sigCmd+12:], uint32(size))
	leFileSize := uint64(dataOff + size - leOff)
	order.PutUint64(out[linkedit+48:], leFileSize)
	if leVMSize < leFileSize {
		const segAlign = 0x4000 // arm64 の頁（amd64 の 0x1000 の倍数）
		order.PutUint64(out[linkedit+32:], (leFileSize+segAlign-1)/segAlign*segAlign)
	}
	textOff, textSize := int64(order.Uint64(b[text+40:])), int64(order.Uint64(b[text+48:]))
	return append(out, sign(out, id, textOff, textSize, f.Type == macho.TypeExec)...), nil
}

// Ident は、ad-hoc 署名した 64 ビットの Mach-O の実行ファイル b の署名の識別子（読めなければ偽）
func Ident(b []byte) (string, bool) {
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
		end := bytes.IndexByte(b[idOff:], 0)
		if end < 0 {
			return "", false
		}
		return string(b[idOff : idOff+end]), true
	}
	return "", false
}
