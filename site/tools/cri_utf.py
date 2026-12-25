"""CRIWARE @UTF (ACB) reader: maps cue names to AWB wave ids.

Format reference: vgmstream src/util/cri_utf.c (header 0x20, schema of
u8 flags|type + u32 name offset, rows of fixed width, string table, data table).
"""
import struct
from pathlib import Path

T_U8, T_I8, T_U16, T_I16, T_U32, T_I32, T_U64, T_I64, T_F32, T_F64, T_STR, T_VLD = range(12)
SIZE = {T_U8: 1, T_I8: 1, T_U16: 2, T_I16: 2, T_U32: 4, T_I32: 4, T_U64: 8, T_I64: 8, T_F32: 4, T_F64: 8, T_STR: 4, T_VLD: 8}


class UtfTable:
    def __init__(self, data: bytes, pos: int = 0):
        self.data = data
        if data[pos:pos + 4] != b"@UTF":
            raise ValueError("not @UTF")
        table_size = struct.unpack(">I", data[pos + 4:pos + 8])[0] + 8
        self.version = struct.unpack(">H", data[pos + 8:pos + 10])[0]
        rows_offset = struct.unpack(">H", data[pos + 10:pos + 12])[0] + 8
        strings_offset = struct.unpack(">I", data[pos + 12:pos + 16])[0] + 8
        data_offset = struct.unpack(">I", data[pos + 16:pos + 20])[0] + 8
        name_offset = struct.unpack(">I", data[pos + 20:pos + 24])[0]
        columns = struct.unpack(">H", data[pos + 24:pos + 26])[0]
        row_width = struct.unpack(">H", data[pos + 26:pos + 28])[0]
        rows = struct.unpack(">I", data[pos + 28:pos + 32])[0]
        self.rows = rows
        self.strings = data[pos + strings_offset:pos + data_offset]
        self.name = self._cstr(name_offset)
        self.cols = []  # (name, type, flag, offset)
        schema = pos + 0x20
        row_col_off = 0
        for _ in range(columns):
            info = data[schema]
            noff = struct.unpack(">I", data[schema + 1:schema + 5])[0]
            schema += 5
            flag, typ = info & 0xF0, info & 0x0F
            if flag & 0x20:  # default value stored in schema
                self.cols.append((self._cstr(noff), typ, flag, schema - pos))
                schema += SIZE[typ]
            else:
                self.cols.append((self._cstr(noff), typ, flag, row_col_off))
                row_col_off += SIZE[typ]
        self.rows_offset = pos + rows_offset
        self.row_width = row_width
        self.data_offset = pos + data_offset
        self.table_offset = pos
        self.table_size = table_size

    def _cstr(self, off):
        end = self.strings.index(b"\x00", off)
        return self.strings[off:end].decode("utf-8", "replace")

    def col(self, name):
        for i, c in enumerate(self.cols):
            if c[0] == name:
                return i
        return -1

    def get(self, row, col):
        if col < 0 or row >= self.rows:
            return None
        name, typ, flag, off = self.cols[col]
        if flag & 0x20:
            base = self.table_offset + off
        else:
            base = self.rows_offset + row * self.row_width + off
        d = self.data
        if typ == T_U8:
            return d[base]
        if typ == T_I8:
            return struct.unpack(">b", d[base:base + 1])[0]
        if typ == T_U16:
            return struct.unpack(">H", d[base:base + 2])[0]
        if typ == T_I16:
            return struct.unpack(">h", d[base:base + 2])[0]
        if typ in (T_U32, T_I32):
            return struct.unpack(">I" if typ == T_U32 else ">i", d[base:base + 4])[0]
        if typ in (T_U64, T_I64):
            return struct.unpack(">Q" if typ == T_U64 else ">q", d[base:base + 8])[0]
        if typ == T_F32:
            return struct.unpack(">f", d[base:base + 4])[0]
        if typ == T_F64:
            return struct.unpack(">d", d[base:base + 8])[0]
        if typ == T_STR:
            soff = struct.unpack(">I", d[base:base + 4])[0]
            return self._cstr(soff)
        if typ == T_VLD:
            o, s = struct.unpack(">II", d[base:base + 8])
            return d[self.data_offset + o:self.data_offset + o + s]
        return None


class Acb:
    def __init__(self, path):
        self.data = Path(path).read_bytes()
        self.header = UtfTable(self.data, 0)
        self._tables = {}

    def table(self, name):
        if name not in self._tables:
            col = self.header.col(name)
            if col < 0 or self.header.rows < 1:
                self._tables[name] = None
            else:
                blob = self.header.get(0, col)
                self._tables[name] = UtfTable(blob, 0) if blob and blob[:4] == b"@UTF" else None
        return self._tables[name]

    def _wave_id(self, wrow):
        w = self.table("WaveformTable")
        if w is None:
            return None
        c = w.col("Id")
        if c < 0:
            c = w.col("StreamAwbId")
        if c < 0:
            c = w.col("MemoryAwbId")
        return w.get(wrow, c) if c >= 0 else None

    def _synth_waves(self, idx, out, depth=0):
        s = self.table("SynthTable")
        if s is None or idx >= s.rows or depth > 4:
            return
        col = s.col("ReferenceItems")
        blob = s.get(idx, col) if col >= 0 else None
        if not blob:
            return
        for i in range(len(blob) // 4):
            t, ref = struct.unpack(">HH", blob[i * 4:i * 4 + 4])
            if t == 1:
                w = self._wave_id(ref)
                if w is not None:
                    out.append(w)
            elif t == 2:
                self._synth_waves(ref, out, depth + 1)
            elif t == 3:
                self._sequence_waves(ref, out, depth + 1)

    def _command_waves(self, cmd, out, depth):
        pos = 0
        while pos + 3 <= len(cmd):
            code = struct.unpack(">H", cmd[pos:pos + 2])[0]
            size = cmd[pos + 2]
            pos += 3
            if code in (2000, 2003) and size >= 4:
                t, ref = struct.unpack(">HH", cmd[pos:pos + 4])
                if t == 2:
                    self._synth_waves(ref, out, depth + 1)
                elif t == 3:
                    self._sequence_waves(ref, out, depth + 1)
            pos += size

    def _track_waves(self, idx, out, depth):
        t = self.table("TrackTable")
        if t is None or idx >= t.rows:
            return
        c = t.col("EventIndex")
        ev = t.get(idx, c) if c >= 0 else None
        if ev is None or ev == 65535:
            return
        tc = self.table("TrackEventTable") or self.table("CommandTable")
        if tc is None or ev >= tc.rows:
            return
        cc = tc.col("Command")
        cmd = tc.get(ev, cc) if cc >= 0 else None
        if cmd:
            self._command_waves(cmd, out, depth)

    def _sequence_waves(self, idx, out, depth=0):
        s = self.table("SequenceTable")
        if s is None or idx >= s.rows or depth > 4:
            return
        n = s.get(idx, s.col("NumTracks")) if s.col("NumTracks") >= 0 else 0
        blob = s.get(idx, s.col("TrackIndex")) if s.col("TrackIndex") >= 0 else None
        if not blob or n is None:
            return
        for i in range(min(n, len(blob) // 2)):
            ti = struct.unpack(">h", blob[i * 2:i * 2 + 2])[0]
            self._track_waves(ti, out, depth + 1)

    def _blockseq_waves(self, idx, out):
        b = self.table("BlockSequenceTable")
        if b is None or idx >= b.rows:
            return
        tb = b.get(idx, b.col("TrackIndex"))
        nt = b.get(idx, b.col("NumTracks")) or 0
        if tb:
            for i in range(min(nt, len(tb) // 2)):
                ti = struct.unpack(">h", tb[i * 2:i * 2 + 2])[0]
                self._track_waves(ti, out, 0)
        bb = b.get(idx, b.col("BlockIndex"))
        nb = b.get(idx, b.col("NumBlocks")) or 0
        bt = self.table("BlockTable")
        if bb and bt is not None:
            for i in range(min(nb, len(bb) // 2)):
                bi = struct.unpack(">h", bb[i * 2:i * 2 + 2])[0]
                if bi >= bt.rows:
                    continue
                tblob = bt.get(bi, bt.col("TrackIndex"))
                n = bt.get(bi, bt.col("NumTracks")) or 0
                for k in range(min(n, len(tblob) // 2)) if tblob else []:
                    ti = struct.unpack(">h", tblob[k * 2:k * 2 + 2])[0]
                    self._track_waves(ti, out, 0)

    def cue_wave_ids(self, cue_index):
        """Return list of AWB wave ids referenced by Cue[cue_index]."""
        cue = self.table("CueTable")
        if cue is None or cue_index >= cue.rows:
            return []
        rt = cue.get(cue_index, cue.col("ReferenceType"))
        ri = cue.get(cue_index, cue.col("ReferenceIndex"))
        out = []
        if rt == 1:
            w = self._wave_id(ri)
            if w is not None:
                out.append(w)
        elif rt == 2:
            self._synth_waves(ri, out)
        elif rt == 3:
            self._sequence_waves(ri, out)
        elif rt == 8:
            self._blockseq_waves(ri, out)
        return out

    def cues(self):
        """[(cue_name, cue_index, [wave ids])] sorted by cue index."""
        names = self.table("CueNameTable")
        rows = []
        if names is not None:
            ci, cn = names.col("CueIndex"), names.col("CueName")
            for r in range(names.rows):
                idx = names.get(r, ci)
                rows.append((names.get(r, cn), idx, self.cue_wave_ids(idx)))
        else:
            cue = self.table("CueTable")
            for idx in range(cue.rows if cue else 0):
                rows.append((f"CUE_{idx:05d}", idx, self.cue_wave_ids(idx)))
        rows.sort(key=lambda x: x[1])
        return rows


def read_afs2(path):
    """Return (count, ids list, offsets list) of a Sinmai AFS2 .awb (little-endian variant)."""
    b = Path(path).read_bytes()
    count = struct.unpack("<H", b[8:10])[0]
    ids = [struct.unpack("<H", b[16 + 2 * i:18 + 2 * i])[0] for i in range(count)]
    base = 16 + 2 * count
    offs = [struct.unpack("<I", b[base + 4 * i:base + 4 * i + 4])[0] for i in range(count + 1)]
    return count, ids, offs


if __name__ == "__main__":
    import sys
    p = sys.argv[1] if len(sys.argv) > 1 else r"C:\Users\24551\Saved Games\SDGB\SDGB1.60\Package\Sinmai_Data\StreamingAssets\A000\SoundData\Voice_Partner_000001.acb"
    acb = Acb(p)
    print("header table:", acb.header.name, "rows", acb.header.rows, "cols", len(acb.header.cols))
    print("columns:", [c[0] for c in acb.header.cols])
    for t in ("CueTable", "CueNameTable", "WaveformTable", "SynthTable", "SequenceTable", "TrackTable", "TrackEventTable"):
        tb = acb.table(t)
        print(f"  {t}: {'None' if tb is None else str(tb.rows) + ' rows, cols=' + str([c[0] for c in tb.cols])}")
    cues = acb.cues()
    print("cues:", len(cues))
    for c in cues[:8]:
        print("  ", c)
    print("  ...")
    for c in cues[-3:]:
        print("  ", c)
    w = acb.table("WaveformTable")
    if w is not None:
        for r in range(min(3, w.rows)):
            print("  wave", r, {c[0]: w.get(r, i) for i, c in enumerate(w.cols)})
    ids = [c[1] for c in cues]
    print("cue indexes monotonic:", ids == sorted(ids), "max", max(ids) if ids else None, "wave ids:", sorted(set(x for c in cues for x in c[2]))[:5], "...", sorted(set(x for c in cues for x in c[2]))[-3:])
