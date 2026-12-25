/* hca2wav: decode every HCA stream inside a CRIWARE AFS2 (.awb) bank to WAV.
 *
 * Usage: hca2wav <file.awb|file.hca> <outdir> [key_hex]
 *   For .awb: writes <outdir>/NNN.wav (NNN = stream index) and prints one
 *             line per stream: "stream NNN ch=<n> rate=<r> frames=<f> delay=<d> pad=<p> status=<s>"
 *   For .hca: writes <outdir>/<name>.wav
 * The AFS2 variant used by maimai (Sinmai) stores little-endian fields:
 *   0x00 "AFS2", 0x04 u8 ver, 0x05 u8 offsize, 0x08 u16 LE count,
 *   0x0C u16 LE alignment, 0x10 u16 LE ids[count], then u32 LE offsets[count+1].
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "clhca.h"

static unsigned char* read_file(const char* path, long* out_size) {
    FILE* f = fopen(path, "rb");
    unsigned char* buf;
    long size;
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    size = ftell(f);
    fseek(f, 0, SEEK_SET);
    buf = (unsigned char*)malloc(size > 0 ? size : 1);
    if (!buf) { fclose(f); return NULL; }
    if (fread(buf, 1, size, f) != (size_t)size) { free(buf); fclose(f); return NULL; }
    fclose(f);
    *out_size = size;
    return buf;
}

static unsigned rd16le(const unsigned char* p) { return p[0] | (p[1] << 8); }
static unsigned rd32le(const unsigned char* p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((unsigned)p[3] << 24); }
static unsigned rd16be(const unsigned char* p) { return (p[0] << 8) | p[1]; }
static unsigned rd32be(const unsigned char* p) { return ((unsigned)p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]; }

static void wr16(FILE* f, unsigned v) { fputc(v & 0xFF, f); fputc((v >> 8) & 0xFF, f); }
static void wr32(FILE* f, unsigned long v) { wr16(f, (unsigned)(v & 0xFFFF)); wr16(f, (unsigned)((v >> 16) & 0xFFFF)); }

static int decode_one(const unsigned char* data, long size, unsigned long long key, const char* out_path, int* out_status) {
    clHCA_stInfo info;
    void* hca;
    unsigned char* buf;
    short* sbuf;
    FILE* f;
    int status, i, ch;
    unsigned block, frame, samples_per_frame;
    unsigned long total_samples, written = 0;

    hca = malloc(clHCA_sizeof());
    if (!hca) return -100;
    clHCA_clear(hca);
    clHCA_SetKey(hca, key);

    {
        int header_size = clHCA_isOurFile(data, 8);
        if (header_size < 0) { free(hca); return header_size; }
        status = clHCA_DecodeHeader(hca, data, header_size);
        if (status < 0) { free(hca); return status; }
    }
    status = clHCA_getInfo(hca, &info);
    if (status < 0) { free(hca); return status; }

    buf = malloc(info.blockSize);
    sbuf = malloc(sizeof(short) * info.channelCount * info.samplesPerBlock);
    if (!buf || !sbuf) { free(hca); free(buf); free(sbuf); return -100; }

    total_samples = (unsigned long)info.blockCount * info.samplesPerBlock;
    if (total_samples <= info.encoderDelay + info.encoderPadding) total_samples = info.encoderDelay + info.encoderPadding;
    samples_per_frame = info.samplesPerBlock;

    f = fopen(out_path, "wb");
    if (!f) { free(hca); free(buf); free(sbuf); return -101; }

    /* WAV header (16-bit PCM) */
    {
        unsigned long data_bytes = (total_samples - info.encoderDelay - info.encoderPadding) * info.channelCount * 2;
        fwrite("RIFF", 1, 4, f);
        wr32(f, 36 + data_bytes);
        fwrite("WAVEfmt ", 1, 8, f);
        wr32(f, 16);
        wr16(f, 1);
        wr16(f, (unsigned)info.channelCount);
        wr32(f, info.samplingRate);
        wr32(f, (unsigned long)info.samplingRate * info.channelCount * 2);
        wr16(f, (unsigned)(info.channelCount * 2));
        wr16(f, 16);
        fwrite("data", 1, 4, f);
        wr32(f, data_bytes);
    }

    clHCA_DecodeReset(hca);
    for (block = 0; block < info.blockCount; block++) {
        long offset = (long)info.headerSize + (long)block * info.blockSize;
        if (offset + (long)info.blockSize > size) { status = -102; break; }
        memcpy(buf, data + offset, info.blockSize);
        status = clHCA_DecodeBlock(hca, buf, info.blockSize);
        if (status < 0) break;
        clHCA_ReadSamples16(hca, sbuf);

        /* trim encoder delay / padding */
        for (frame = 0; frame < samples_per_frame; frame++) {
            unsigned long pos = (unsigned long)block * samples_per_frame + frame;
            if (pos < info.encoderDelay) continue;
            if (pos >= total_samples - info.encoderPadding) continue;
            for (ch = 0; ch < (int)info.channelCount; ch++) {
                short s = sbuf[frame * info.channelCount + ch];
                wr16(f, (unsigned)(unsigned short)s);
            }
            written++;
        }
    }
    fclose(f);
    free(hca); free(buf); free(sbuf);
    if (out_status) *out_status = status;
    (void)i;
    return status < 0 ? status : 0;
}

static int is_awb(const unsigned char* b) { return b[0] == 'A' && b[1] == 'F' && b[2] == 'S' && b[3] == '2'; }

int main(int argc, char** argv) {
    const char* in_path, * out_dir;
    unsigned long long key = 0x7F4551499DF55E68ULL;
    unsigned char* data;
    long size;
    char out_path[1024];

    if (argc < 3) {
        fprintf(stderr, "usage: %s <file.awb|file.hca> <outdir> [key_hex]\n", argv[0]);
        return 2;
    }
    in_path = argv[1];
    out_dir = argv[2];
    if (argc >= 4) key = _strtoui64(argv[3], NULL, 16);

    data = read_file(in_path, &size);
    if (!data) { fprintf(stderr, "cannot read %s\n", in_path); return 1; }

    if (is_awb(data)) {
        unsigned count, off_base, k;
        if (size < 0x10) return 1;
        count = rd16le(data + 8);
        off_base = 0x10 + 2 * count;
        if ((long)(off_base + 4 * (count + 1)) > size) { fprintf(stderr, "bad awb\n"); return 1; }
        for (k = 0; k < count; k++) {
            unsigned start = rd32le(data + off_base + 4 * k);
            unsigned end = rd32le(data + off_base + 4 * (k + 1));
            long hdr = -1, p;
            int status = 0, rc;
            if (end > (unsigned)size || start >= end) { printf("stream %u status=-200\n", k); continue; }
            /* locate the (masked) HCA magic within the first 64 bytes */
            for (p = start; p + 8 <= end && p < start + 64; p++) {
                unsigned v = rd32be(data + p) & 0x7F7F7F7Fu;
                if (v == 0x48434100u) { hdr = p; break; }
            }
            if (hdr < 0) { printf("stream %u status=-201\n", k); continue; }
            sprintf(out_path, "%s/%03u.wav", out_dir, k);
            rc = decode_one(data + hdr, end - hdr, key, out_path, &status);
            if (rc == 0) {
                clHCA_stInfo info;
                void* h = malloc(clHCA_sizeof());
                clHCA_clear(h);
                if (clHCA_DecodeHeader(h, data + hdr, clHCA_isOurFile(data + hdr, 8)) == 0 && clHCA_getInfo(h, &info) == 0) {
                    printf("stream %u ch=%u rate=%u frames=%u delay=%u pad=%u status=0\n", k, info.channelCount, info.samplingRate, info.blockCount, info.encoderDelay, info.encoderPadding);
                }
                free(h);
            } else {
                printf("stream %u status=%d\n", k, rc);
            }
        }
    } else {
        char* base = strrchr(in_path, '\\');
        char* dot;
        char name[512];
        if (!base) base = strrchr(in_path, '/');
        base = base ? base + 1 : in_path;
        strncpy(name, base, sizeof(name) - 1); name[sizeof(name) - 1] = 0;
        dot = strrchr(name, '.');
        if (dot) *dot = 0;
        sprintf(out_path, "%s/%s.wav", out_dir, name);
        {
            int rc = decode_one(data, size, key, out_path, NULL);
            if (rc < 0) { fprintf(stderr, "decode failed: %d\n", rc); return 1; }
        }
    }
    free(data);
    return 0;
}
