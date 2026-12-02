/* qrwifi: decode the first QR code in a JPEG file and print its text.
 * exit 0 = text printed, 1 = no QR code found, 2 = cannot read the picture.
 * The camera's wide lens blurs and bends the picture, so if the plain picture fails the program
 * retries cleaned-up versions of it (sharpened, shrunk, contrast-stretched) before giving up.
 * Built from quirc (ISC licence) and stb_image (public domain), JPEG only. */
#define STBI_ONLY_JPEG
#define STBI_NO_STDIO
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#define STB_IMAGE_IMPLEMENTATION
#include "vendor/stb_image.h"
#include "vendor/quirc.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int found_box[4], found_any;   /* bounding box of the first code seen, even if it could not be decoded */

static int try_decode(const unsigned char *g, int w, int h)
{
	struct quirc *q = quirc_new(); unsigned char *buf; int i, n, rc = 1;
	if (!q) return 1;
	if (quirc_resize(q, w, h) < 0) { quirc_destroy(q); return 1; }
	buf = quirc_begin(q, NULL, NULL);
	memcpy(buf, g, (size_t)w * h);
	quirc_end(q);
	n = quirc_count(q);
	for (i = 0; i < n && rc; i++) {
		struct quirc_code code; struct quirc_data data;
		quirc_extract(q, i, &code);
		if (!found_any) {
			int k; found_any = 1; found_box[0] = found_box[1] = 1 << 30; found_box[2] = found_box[3] = -1;
			for (k = 0; k < 4; k++) {
				if (code.corners[k].x < found_box[0]) found_box[0] = code.corners[k].x;
				if (code.corners[k].y < found_box[1]) found_box[1] = code.corners[k].y;
				if (code.corners[k].x > found_box[2]) found_box[2] = code.corners[k].x;
				if (code.corners[k].y > found_box[3]) found_box[3] = code.corners[k].y;
			}
		}
		if (quirc_decode(&code, &data) == QUIRC_SUCCESS) {
			fwrite(data.payload, 1, data.payload_len, stdout);
			rc = 0;
		}
	}
	quirc_destroy(q);
	return rc;
}

static unsigned char clamp8(int v) { return v < 0 ? 0 : v > 255 ? 255 : (unsigned char)v; }

/* box blur, radius r, edges clamped */
static unsigned char *box_blur(const unsigned char *s, int w, int h, int r)
{
	unsigned char *t = malloc((size_t)w * h), *o = malloc((size_t)w * h);
	int x, y, k, n = 2 * r + 1, acc;
	if (!t || !o) { free(t); free(o); return NULL; }
	for (y = 0; y < h; y++) {
		const unsigned char *row = s + (size_t)y * w;
		acc = 0; for (k = -r; k <= r; k++) acc += row[k < 0 ? 0 : k >= w ? w - 1 : k];
		for (x = 0; x < w; x++) {
			t[(size_t)y * w + x] = (unsigned char)(acc / n);
			acc += row[x + r + 1 >= w ? w - 1 : x + r + 1] - row[x - r < 0 ? 0 : x - r];
		}
	}
	for (x = 0; x < w; x++) {
		acc = 0; for (k = -r; k <= r; k++) acc += t[(size_t)(k < 0 ? 0 : k >= h ? h - 1 : k) * w + x];
		for (y = 0; y < h; y++) {
			o[(size_t)y * w + x] = (unsigned char)(acc / n);
			acc += t[(size_t)(y + r + 1 >= h ? h - 1 : y + r + 1) * w + x] - t[(size_t)(y - r < 0 ? 0 : y - r) * w + x];
		}
	}
	free(t);
	return o;
}

static unsigned char *sharpen(const unsigned char *s, int w, int h, int r, int amount_x10)
{
	unsigned char *b = box_blur(s, w, h, r), *o; size_t i, N = (size_t)w * h;
	if (!b) return NULL;
	o = malloc(N); if (!o) { free(b); return NULL; }
	for (i = 0; i < N; i++) o[i] = clamp8(s[i] + ((int)s[i] - (int)b[i]) * amount_x10 / 10);
	free(b);
	return o;
}

/* area-average resize by num/den (num < den) */
static unsigned char *shrink(const unsigned char *s, int w, int h, int num, int den, int *nw, int *nh)
{
	int W = w * num / den, H = h * num / den, x, y, i, j; unsigned char *o = malloc((size_t)W * H);
	if (!o) return NULL;
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		int x0 = x * den / num, x1 = (x + 1) * den / num, y0 = y * den / num, y1 = (y + 1) * den / num, sum = 0, c = 0;
		if (x1 > w) x1 = w; if (y1 > h) y1 = h; if (x1 <= x0) x1 = x0 + 1; if (y1 <= y0) y1 = y0 + 1;
		for (j = y0; j < y1; j++) for (i = x0; i < x1; i++) { sum += s[(size_t)j * w + i]; c++; }
		o[(size_t)y * W + x] = (unsigned char)(sum / c);
	}
	*nw = W; *nh = H;
	return o;
}

static void stretch(unsigned char *g, size_t N)
{
	size_t i, hist[256] = {0}, acc = 0; int lo = 0, hi = 255;
	for (i = 0; i < N; i++) hist[g[i]]++;
	while (lo < 255 && (acc += hist[lo]) < N / 50) lo++;
	acc = 0; while (hi > 0 && (acc += hist[hi]) < N / 50) hi--;
	if (hi - lo < 40) return;
	for (i = 0; i < N; i++) g[i] = clamp8(((int)g[i] - lo) * 255 / (hi - lo));
}


/* bilinear resize of a crop to a new width */
static unsigned char *resize_to(const unsigned char *s, int w, int h, int nw, int *nh)
{
	int H = h * nw / w, x, y; unsigned char *o; const unsigned char *src = s; unsigned char *tmp = NULL;
	if (nw * 3 < w * 2) { tmp = box_blur(s, w, h, (w / nw) > 2 ? 1 : 1); if (tmp) src = tmp; }
	o = malloc((size_t)nw * H);
	if (!o) { free(tmp); return NULL; }
	for (y = 0; y < H; y++) for (x = 0; x < nw; x++) {
		int fx = x * (w - 1) * 256 / (nw - 1 ? nw - 1 : 1), fy = y * (h - 1) * 256 / (H - 1 ? H - 1 : 1);
		int x0 = fx >> 8, y0 = fy >> 8, ax = fx & 255, ay = fy & 255;
		int x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0;
		int top = src[(size_t)y0 * w + x0] * (256 - ax) + src[(size_t)y0 * w + x1] * ax;
		int bot = src[(size_t)y1 * w + x0] * (256 - ax) + src[(size_t)y1 * w + x1] * ax;
		o[(size_t)y * nw + x] = (unsigned char)((top * (256 - ay) + bot * ay) >> 16);
	}
	free(tmp);
	*nh = H;
	return o;
}

static unsigned char *apply_filter(const unsigned char *s, int w, int h, int f)
{
	unsigned char *o = NULL, *t;
	size_t N = (size_t)w * h;
	switch (f) {
	case 0: o = malloc(N); if (o) memcpy(o, s, N); break;
	case 1: o = sharpen(s, w, h, 2, 20); break;
	case 2: o = sharpen(s, w, h, 3, 30); break;
	case 3: o = box_blur(s, w, h, 1); break;
	case 4: t = malloc(N); if (!t) break; memcpy(t, s, N); stretch(t, N); o = sharpen(t, w, h, 3, 25); free(t); break;
	}
	return o;
}


/* --adpcm <file>: expand a 4-bit IMA ADPCM prompt to 16-bit mono PCM on stdout (the announcements are stored this way to save flash) */
static int adpcm_play(const char *path)
{
	static const short st[89] = { 7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767 };
	static const signed char ix[8] = { -1, -1, -1, -1, 2, 4, 6, 8 };
	FILE *f = fopen(path, "rb"); int c, pred = 0, idx = 0, k;
	if (!f) return 2;
	while ((c = fgetc(f)) != EOF)
		for (k = 0; k < 2; k++) {
			int nb = k ? (c >> 4) & 15 : c & 15, step = st[idx], d = step >> 3; short o;
			if (nb & 1) d += step >> 2;
			if (nb & 2) d += step >> 1;
			if (nb & 4) d += step;
			if (nb & 8) d = -d;
			pred += d; if (pred > 32767) pred = 32767; if (pred < -32768) pred = -32768;
			idx += ix[nb & 7]; if (idx < 0) idx = 0; if (idx > 88) idx = 88;
			o = (short)pred; fwrite(&o, 2, 1, stdout);
		}
	fclose(f);
	return 0;
}

int main(int argc, char **argv)
{
	FILE *f; unsigned char *jpg, *gray; long n; int w, h, ch, v, rc;
	static const int widths[] = { 300, 360, 420, 240, 500 };
	if (argc < 2) return 2;
	if (argc >= 3 && !strcmp(argv[1], "--adpcm")) return adpcm_play(argv[2]);
	f = fopen(argv[1], "rb"); if (!f) return 2;
	fseek(f, 0, SEEK_END); n = ftell(f); fseek(f, 0, SEEK_SET);
	if (n <= 0 || n > 4000000) { fclose(f); return 2; }
	jpg = malloc(n); if (!jpg || fread(jpg, 1, n, f) != (size_t)n) { fclose(f); return 2; }
	fclose(f);
	gray = stbi_load_from_memory(jpg, (int)n, &w, &h, &ch, 1);
	free(jpg);
	if (!gray) return 2;
	rc = try_decode(gray, w, h);            /* plain picture first */
	if (rc && found_any) {                   /* a code is there but unreadable: cut it out and try cleaned-up versions */
		int mx = (found_box[2] - found_box[0]) / 6 + 6, my = (found_box[3] - found_box[1]) / 6 + 6;
		int x0 = found_box[0] - mx, y0 = found_box[1] - my, x1 = found_box[2] + mx, y1 = found_box[3] + my, cw, chh, i, j;
		unsigned char *crop;
		if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > w) x1 = w; if (y1 > h) y1 = h;
		cw = x1 - x0; chh = y1 - y0;
		crop = malloc((size_t)cw * chh);
		if (crop && cw > 40 && chh > 40) {
			for (j = 0; j < chh; j++) memcpy(crop + (size_t)j * cw, gray + (size_t)(y0 + j) * w + x0, cw);
			for (i = 0; i < 5 && rc; i++) {
				int nh; unsigned char *r = resize_to(crop, cw, chh, widths[i], &nh);
				if (!r) continue;
				for (v = 0; v < 5 && rc; v++) {
					unsigned char *p = apply_filter(r, widths[i], nh, v);
					if (p) { rc = try_decode(p, widths[i], nh); free(p); }
				}
				free(r);
			}
		}
		free(crop);
	}
	stbi_image_free(gray);
	return rc;
}
