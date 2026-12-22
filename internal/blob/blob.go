package blob

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"unsafe"
)

// Block is how much of a big file the live engine reads at once.
const Block = 1 << 16

type Blob struct{ b []byte }

func Of(b []byte) *Blob { return &Blob{b} }

func (x *Blob) Len() int            { return len(x.b) }
func (x *Blob) Bytes() []byte       { return x.b }
func (x *Blob) U32(at int) int      { return int(binary.LittleEndian.Uint32(x.At(at, 4))) }
func (x *Blob) At(at, n int) []byte { return x.b[at : at+n] }

func (x *Blob) Uvarint(at int) (int, int) {
	n, k := binary.Uvarint(x.At(at, min(binary.MaxVarintLen32, len(x.b)-at)))
	return int(n), at + k
}

func (x *Blob) Str(at int) (string, int) {
	n, at := x.Uvarint(at)
	if n == 0 {
		return "", at
	}
	s := x.At(at, n)
	return unsafe.String(unsafe.SliceData(s), len(s)), at + n
}

type Writer struct{ B []byte }

func (w *Writer) U32(v ...int) {
	for _, x := range v {
		w.B = binary.LittleEndian.AppendUint32(w.B, uint32(x))
	}
}

func (w *Writer) Uvarint(n int) { w.B = binary.AppendUvarint(w.B, uint64(n)) }

func (w *Writer) Str(s string) int {
	at := len(w.B)
	w.Uvarint(len(s))
	w.B = append(w.B, s...)
	return at
}

func (w *Writer) Reserve(n int) int {
	at := len(w.B)
	w.B = append(w.B, make([]byte, 4*n)...)
	return at
}

func (w *Writer) Put(at, v int) { binary.LittleEndian.PutUint32(w.B[at:], uint32(v)) }

func Write(path string, b []byte) error {
	tmp := filepath.Clean(path) + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
