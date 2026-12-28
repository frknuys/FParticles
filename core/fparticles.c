/*
 * FParticles core. Two things happen every frame:
 *   act   : all particles move. Plain arithmetic, no trigonometry.
 *   think : a small slice of particles decides (~8 times/s per particle).
 * Every particle has a single value: its heat. That is its color, and its wit comes from
 * it too: the hotter, the cleverer (with inverse, the colder). Those with little wit are
 * dreamy: they wander, arrive late and take the long way round.
 *
 * Wind and crowd are written to a coarse grid. A particle reads only its own cell, so
 * the cost of a frame is always the same.
 *
 * Intermediate results are double, stored ones float: same behavior on every platform.
 */
#include "fparticles.h"

#ifdef __wasm__
/* No standard library: math comes from the browser, memory from web/wasm/fparticles.wasm.c. */
#include <stddef.h>
double sin(double);
double cos(double);
double exp(double);
double expm1(double);
double log(double);
double pow(double, double);
void *malloc(size_t);
void free(void *);
#define sqrt __builtin_sqrt
#define floor __builtin_floor
#define memset __builtin_memset
#define memcpy __builtin_memcpy
#else
#include <math.h>
#include <stdlib.h>
#include <string.h>
#endif

#ifdef __clang__
#pragma STDC FP_CONTRACT OFF
#endif

#define TAU 6.283185307179586
#define COLS 64
#define ROWS 40
#define CELLS (COLS * ROWS)
#define THINKS 8     /* decisions per second per particle */
#define FAST 2.6     /* speed that matches the hottest end of the scale, units/s */
#define TRIP 2.0     /* fast part of a morph, s; everyone slows down after it */
#define CALM 0.002   /* wind below this is invisible and is not computed */
#define SPAN 1.6     /* half of the area used for sorting */

struct fp_shape {
	uint32_t count;
	float *points, *spin, *warm, *edge, *aura;
	uint32_t *order;
};

struct fp_engine {
	uint32_t count, active;
	double time;
	uint32_t seed;
	int inverse;
	fp_tuning tuning;
	double bend; /* denominator of the wit curve, so it is not recomputed for every particle */

	float *out;      /* x, y, z, heat */
	uint8_t *mode;   /* current decision */
	float *velocity;
	float *home;
	float *spin;     /* rotation of its place around the z axis, radians/s */
	float *offset;   /* how far from its place it is aiming */
	float *drive;    /* pull, damping, reach, lightness */

	/* Character: inborn, never changes. */
	float *nature;   /* being hot or cold by nature */
	float *nerve;    /* drifting forward or backward while wandering */
	float *interest; /* curiosity: how far it wanders */
	float *social;   /* going along with the herd */
	float *soft;     /* personal offset around the line */
	float *boredom;

	/* The waiting shape: everyone notices in their own time. */
	int32_t *pending;
	float *depart;
	float *goal, *goal_spin, *goal_warm, *goal_edge, *goal_aura;
	double goal_time;
	uint32_t *work; /* room for sorting during a morph */

	float *warm;   /* crowding of its place, measured widely */
	float *edge;   /* measured narrowly: thin lines and edges stand out */
	float *rooted; /* its heat if it never left its place */
	float *aura;   /* way from its place to the nearest outside of the shape */
	float *heat;   /* the heat it reaches when not moving */

	float air[CELLS * 2];   /* wind x, y */
	float crowd[CELLS * 3]; /* mean velocity x, y, weight */
	double storm;
	double pace;    /* 0: shape at rest, 1: shape changing; slides smoothly between */
	double cap;     /* current speed limit */
	double changed; /* time of the last shape change */
	double matrix[8], sway[8]; /* sway: change of the matrix per second */
	int posed;
	double yaw, pitch, scale;
	uint32_t cursor;
	double quota;
	double half_width, half_height, to_col, to_row;
};

/* Not-a-number (NaN) becomes low too: the result is always safe as an index. */
static double clamp(double v, double low, double high) { return v > low ? (v < high ? v : high) : low; }

static int finite_all(const double *values, int count) {
	for (int k = 0; k < count; k++) if (!(values[k] - values[k] == 0)) return 0;
	return 1;
}

/* Seeded random number (mulberry32). */
double fp_random(fp_engine *e) {
	e->seed += 0x6d2b79f5u;
	uint32_t a = e->seed;
	uint32_t t = (a ^ (a >> 15)) * (1u | a);
	t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t;
	return (double)(t ^ (t >> 14)) / 4294967296.0;
}

/* ---- Preparing a shape ---- */

static uint32_t spread(uint32_t n) {
	n = (n | (n << 4)) & 0x0f0f;
	n = (n | (n << 2)) & 0x3333;
	return (n | (n << 1)) & 0x5555;
}

static uint32_t morton(const float *point) {
	uint32_t x = (uint32_t)clamp(((point[0] / SPAN) * 0.5 + 0.5) * 255, 0, 255);
	uint32_t y = (uint32_t)clamp(((point[1] / SPAN) * 0.5 + 0.5) * 255, 0, 255);
	return spread(x) | (spread(y) << 1);
}

/* Orders points so that neighbors in space end up side by side. O(n). */
static int neighbours(const float *points, uint32_t count, uint32_t stride, uint32_t *order) {
	uint32_t *starts = malloc(65537 * sizeof *starts);
	if (!starts) return 0;
	memset(starts, 0, 65537 * sizeof *starts);
	for (uint32_t i = 0; i < count; i++) starts[morton(points + i * stride) + 1]++;
	for (uint32_t k = 0; k < 65536; k++) starts[k + 1] += starts[k];
	for (uint32_t i = 0; i < count; i++) order[starts[morton(points + i * stride)]++] = i;
	free(starts);
	return 1;
}

/* Writes the order of non-negative numbers, smallest first, to order (two-pass radix). */
static void sort(const float *values, uint32_t *order, uint32_t *spare, uint32_t count, uint32_t *tally) {
	for (uint32_t i = 0; i < count; i++) order[i] = i;
	for (int shift = 0; shift < 32; shift += 16) {
		memset(tally, 0, 65537 * sizeof *tally);
		for (uint32_t i = 0; i < count; i++) {
			uint32_t bits;
			memcpy(&bits, values + i, 4);
			tally[((bits >> shift) & 0xffff) + 1]++;
		}
		for (uint32_t k = 0; k < 65536; k++) tally[k + 1] += tally[k];
		for (uint32_t i = 0; i < count; i++) {
			uint32_t bits;
			memcpy(&bits, values + order[i], 4);
			spare[tally[(bits >> shift) & 0xffff]++] = order[i];
		}
		uint32_t *swap = order;
		order = spare;
		spare = swap;
	}
}

typedef struct {
	uint32_t at[8];
	double share[8];
} fp_spots;

/* The eight cubes around a point and their shares, so that cube borders stay invisible. */
static void spots(const float *point, uint32_t N, fp_spots *to) {
	double f[3];
	uint32_t c[3];
	for (int k = 0; k < 3; k++) {
		double v = clamp((point[k] / SPAN) * 0.5 + 0.5, 0, 1) * (N - 1.01);
		c[k] = (uint32_t)v;
		f[k] = v - c[k];
	}
	uint32_t at = c[0] + c[1] * N + c[2] * N * N;
	for (uint32_t k = 0; k < 8; k++) {
		double wx = k & 1 ? f[0] : 1 - f[0];
		double wy = k & 2 ? f[1] : 1 - f[1];
		double wz = k & 4 ? f[2] : 1 - f[2];
		to->at[k] = at + (k & 1) + ((k >> 1) & 1) * N + (k >> 2) * N * N;
		to->share[k] = wx * wy * wz;
	}
}

/*
 * Natural heat of the shape, 0..1 per point: hot inside and where it is crowded, cold at
 * edges, tips and sparse places. Density is counted in cubes, spread to the neighbors and
 * then turned into a ranking: like the automatic gain of a thermal camera, every shape
 * uses the whole scale.
 */
static int warmth(const float *points, uint32_t count, uint32_t N, float *dense) {
	uint32_t cells = N * N * N;
	float *grid = malloc(cells * sizeof *grid);
	float *next = malloc(cells * sizeof *next);
	uint32_t *sorted = malloc(count * sizeof *sorted);
	uint32_t *spare = malloc(count * sizeof *spare);
	uint32_t *tally = malloc(65537 * sizeof *tally);
	int ok = grid && next && sorted && spare && tally;
	if (ok) {
		fp_spots s;
		memset(grid, 0, cells * sizeof *grid);
		for (uint32_t i = 0; i < count; i++) {
			spots(points + i * 3, N, &s);
			for (int k = 0; k < 8; k++) grid[s.at[k]] = (float)(grid[s.at[k]] + s.share[k]);
		}
		uint32_t steps[3] = {1, N, N * N};
		for (int pass = 0; pass < 6; pass++) {
			uint32_t step = steps[pass % 3];
			for (uint32_t k = 0; k < cells; k++) {
				double below = k >= step ? grid[k - step] : 0;
				double above = k + step < cells ? grid[k + step] : 0;
				next[k] = (float)((below + 2 * (double)grid[k] + above) / 4);
			}
			float *swap = grid;
			grid = next;
			next = swap;
		}
		for (uint32_t i = 0; i < count; i++) {
			double sum = 0;
			spots(points + i * 3, N, &s);
			for (int k = 0; k < 8; k++) sum += grid[s.at[k]] * s.share[k];
			dense[i] = (float)sum;
		}
		/* Its rank is its heat; equal ones share the same rank. */
		sort(dense, sorted, spare, count, tally);
		uint32_t first = 0;
		float last = dense[sorted[0]];
		for (uint32_t k = 0; k < count; k++) {
			float *value = dense + sorted[k];
			if (*value != last) {
				first = k;
				last = *value;
			}
			*value = (float)((double)first / count);
		}
	}
	free(tally);
	free(spare);
	free(sorted);
	free(next);
	free(grid);
	return ok;
}

static int inside(int32_t k, int32_t N, int flat) {
	int32_t x = k % N, y = (k / N) % N, z = k / N / N;
	return x >= 1 && x <= N - 2 && y >= 1 && y <= N - 2 && (flat || (z >= 1 && z <= N - 2));
}

static int32_t apart(int32_t a, int32_t b, int32_t N) {
	int32_t x = a % N - b % N;
	int32_t y = (a / N) % N - (b / N) % N;
	int32_t z = a / N / N - b / N / N;
	return x * x + y * y + z * z;
}

/*
 * Distance (x, y, z) from every place to the nearest point outside the shape. The outside
 * is found by filling from a corner; the inside of a hollow shape is not aura. For a flat
 * shape only the sides count: front and back would show up on top of the shape.
 */
static int aura_of(const float *points, uint32_t count, float *aura) {
	float near = points[2], far = points[2];
	for (uint32_t i = 0; i < count; i++) {
		float z = points[i * 3 + 2];
		if (z < near) near = z;
		if (z > far) far = z;
	}
	const int flat = (double)far - near < 0.4;
	const int32_t N = flat ? 112 : 48;
	const uint32_t cells = (uint32_t)(N * N * (flat ? 1 : N));
	const double cell = (2 * SPAN) / N;
	uint32_t *at = malloc(count * sizeof *at);
	uint32_t *crowd = malloc(cells * sizeof *crowd);
	int32_t *from = malloc(cells * sizeof *from);
	int32_t *queue = malloc(cells * sizeof *queue);
	uint8_t *seen = malloc(cells);
	int ok = at && crowd && from && queue && seen;
	if (ok) {
		uint32_t used = 0;
		memset(crowd, 0, cells * sizeof *crowd);
		for (uint32_t i = 0; i < count; i++) {
			uint32_t c[3];
			for (int k = 0; k < 3; k++) c[k] = (uint32_t)clamp((points[i * 3 + k] + SPAN) / cell, 1, N - 2);
			at[i] = c[0] + c[1] * N + (flat ? 0 : c[2] * N * N);
			if (crowd[at[i]]++ == 0) used++;
		}
		const double full = (0.2 * count) / used; /* sparse dust does not count as the border */
		const int32_t steps[6] = {1, -1, N, -N, N * N, -N * N};
		const int ways = flat ? 4 : 6;

		/* Outside: spreads from the corner until it hits the shape. Where it hits is the shell. */
		memset(seen, 0, cells);
		memset(from, 0xff, cells * sizeof *from);
		uint32_t tail = 0;
		queue[tail++] = 1 + N + (flat ? 0 : N * N);
		seen[queue[0]] = 1;
		for (uint32_t q = 0; q < tail; q++) {
			int32_t here = queue[q];
			for (int s = 0; s < ways; s++) {
				int32_t k = here + steps[s];
				if (!inside(k, N, flat) || seen[k]) continue;
				if (crowd[k] <= full) {
					seen[k] = 1;
					queue[tail++] = k;
				} else from[here] = here;
			}
		}

		/* Spread from the shell: every cell learns its nearest shell cell, and corrects it if a
		 * nearer one turns up. A cell already waiting is not queued twice, so the queue suffices. */
		uint32_t waiting = 0;
		for (uint32_t q = 0; q < tail; q++) if (from[queue[q]] >= 0) queue[waiting++] = queue[q];
		memset(seen, 0, cells);
		for (uint32_t q = 0; q < waiting; q++) seen[queue[q]] = 1;
		uint32_t head = 0;
		tail = waiting % cells;
		while (waiting > 0) {
			int32_t here = queue[head];
			head = (head + 1) % cells;
			waiting--;
			seen[here] = 0;
			int32_t source = from[here];
			for (int s = 0; s < ways; s++) {
				int32_t k = here + steps[s];
				if (!inside(k, N, flat) || (from[k] >= 0 && apart(k, from[k], N) <= apart(k, source, N))) continue;
				from[k] = source;
				if (seen[k]) continue;
				seen[k] = 1;
				queue[tail] = k;
				tail = (tail + 1) % cells;
				waiting++;
			}
		}

		for (uint32_t i = 0; i < count; i++) {
			int32_t k = from[at[i]];
			float *to = aura + i * 3;
			to[0] = to[1] = to[2] = 0;
			if (k < 0) continue;
			to[0] = (float)((k % N + 0.5) * cell - SPAN - points[i * 3]);
			to[1] = (float)(((k / N) % N + 0.5) * cell - SPAN - points[i * 3 + 1]);
			if (!flat) to[2] = (float)((k / N / N + 0.5) * cell - SPAN - points[i * 3 + 2]);
		}
	}
	free(seen);
	free(queue);
	free(from);
	free(crowd);
	free(at);
	return ok;
}

fp_shape *fp_shape_create(fp_engine *e, const float *points, uint32_t total, const float *spin, const float *heat) {
	if (!points || total == 0) return NULL;
	/* x - x is 0 only for finite numbers. */
	for (size_t i = 0; i < (size_t)total * 3; i++) if (!(points[i] - points[i] == 0)) return NULL;
	if (spin) for (uint32_t i = 0; i < total; i++) if (!(spin[i] - spin[i] == 0)) return NULL;
	if (heat) for (uint32_t i = 0; i < total; i++) if (!(heat[i] - heat[i] == 0)) return NULL;
	const uint32_t count = e->count;
	fp_shape *shape = malloc(sizeof *shape + (size_t)count * 10 * sizeof(float));
	if (!shape) return NULL;
	float *room = (float *)(shape + 1);
	shape->count = count;
	shape->points = room;
	shape->aura = room + (size_t)count * 3;
	shape->spin = room + (size_t)count * 6;
	shape->warm = room + (size_t)count * 7;
	shape->edge = room + (size_t)count * 8;
	shape->order = (uint32_t *)(room + (size_t)count * 9);
	for (uint32_t i = 0; i < count; i++) {
		uint32_t from = total == count ? i : (uint32_t)(fp_random(e) * total);
		for (int k = 0; k < 3; k++) shape->points[i * 3 + k] = points[from * 3 + k];
		shape->spin[i] = spin ? spin[from] : 0;
		if (heat) shape->warm[i] = shape->edge[i] = (float)clamp(heat[from], 0, 1);
	}
	if ((heat || (warmth(shape->points, count, 40, shape->warm) && warmth(shape->points, count, 72, shape->edge))) &&
		aura_of(shape->points, count, shape->aura) && neighbours(shape->points, count, 3, shape->order)) return shape;
	free(shape);
	return NULL;
}

void fp_shape_destroy(fp_shape *shape) { free(shape); }

/* ---- Setup ---- */

/* Dust scattered over the screen: the shapeless state. */
static void dust(fp_engine *e, float *to) {
	to[0] = (float)((fp_random(e) * 2 - 1) * e->half_width * 1.1);
	to[1] = (float)((fp_random(e) * 2 - 1) * e->half_height * 1.1);
	to[2] = (float)(fp_random(e) * 2.4 - 1.2);
}

static void born(fp_engine *e) {
	for (uint32_t i = 0; i < e->count; i++) {
		e->nature[i] = (float)fp_random(e);
		e->nerve[i] = (float)fp_random(e);
		e->interest[i] = (float)fp_random(e);
		e->social[i] = (float)fp_random(e);
		e->boredom[i] = (float)fp_random(e);
		double a = fp_random(e) * TAU;
		double far = sqrt(-2 * log(1 - fp_random(e) * 0.99));
		double r = far * 0.0065 * (0.4 + 1.2 * fp_random(e));
		e->soft[i * 2] = (float)(cos(a) * r);
		e->soft[i * 2 + 1] = (float)(sin(a) * r);
		dust(e, e->out + i * 4);
		for (int k = 0; k < 3; k++) e->home[i * 3 + k] = e->out[i * 4 + k];
		e->out[i * 4 + 3] = 0.1f;
		e->drive[i * 4] = 16;
		e->drive[i * 4 + 1] = 7;
		e->drive[i * 4 + 2] = 0.7f;
		e->drive[i * 4 + 3] = (float)(4 + 8 * fp_random(e));
		e->pending[i] = -1;
		e->warm[i] = e->edge[i] = e->heat[i] = 0.1f;
		e->rooted[i] = 0.5f;
	}
}

fp_engine *fp_create(uint32_t count, uint32_t seed) {
	if (count == 0 || count > 16000000) return NULL;
	const size_t n = count;
	/* All arrays in one block: 47 four-byte numbers and one byte of mode per particle. */
	const size_t bytes = sizeof(fp_engine) + n * 47 * sizeof(float) + n + 15;
	fp_engine *e = malloc(bytes);
	if (!e) return NULL;
	memset(e, 0, bytes);
	/* The output starts on 16 bytes, so it can be read as 4-wide SIMD vectors. */
	float *room = (float *)(((uintptr_t)(e + 1) + 15) & ~(uintptr_t)15);
#define TAKE(name, width) e->name = (void *)room; room += n * (width)
	TAKE(out, 4);
	TAKE(velocity, 3);
	TAKE(home, 3);
	TAKE(offset, 3);
	TAKE(drive, 4);
	TAKE(aura, 3);
	TAKE(spin, 1);
	TAKE(heat, 1);
	TAKE(warm, 1);
	TAKE(edge, 1);
	TAKE(rooted, 1);
	TAKE(nature, 1);
	TAKE(nerve, 1);
	TAKE(interest, 1);
	TAKE(social, 1);
	TAKE(soft, 2);
	TAKE(boredom, 1);
	TAKE(pending, 1);
	TAKE(depart, 1);
	TAKE(goal, 3);
	TAKE(goal_aura, 3);
	TAKE(goal_spin, 1);
	TAKE(goal_warm, 1);
	TAKE(goal_edge, 1);
	TAKE(work, 4);
	TAKE(mode, 0);
#undef TAKE
	e->count = e->active = count;
	e->seed = seed;
	e->changed = -1e30;
	e->scale = 1;
	fp_tuning tuning;
	fp_tuning_default(&tuning);
	fp_set_tuning(e, &tuning);
	fp_set_bounds(e, 2.6, 1.6);
	born(e);
	return e;
}

void fp_destroy(fp_engine *e) { free(e); }

/* Turns the place and aura of a particle by a radians around the z axis. */
static void turn(fp_engine *e, uint32_t i, double a) {
	if (a == 0) return;
	const double c = cos(a), s = sin(a);
	float *home = e->home + (size_t)i * 3, *aura = e->aura + (size_t)i * 3;
	const double x = home[0], y = home[1], ax = aura[0], ay = aura[1];
	home[0] = (float)(x * c - y * s);
	home[1] = (float)(x * s + y * c);
	aura[0] = (float)(ax * c - ay * s);
	aura[1] = (float)(ax * s + ay * c);
}

const float *fp_out(const fp_engine *e) { return e->out; }
uint32_t fp_count(const fp_engine *e) { return e->count; }
double fp_time(const fp_engine *e) { return e->time; }
uint32_t fp_active(const fp_engine *e) { return e->active; }
void fp_set_inverse(fp_engine *e, int inverse) { e->inverse = inverse; }

void fp_tuning_default(fp_tuning *t) {
	t->density = 0.6;
	t->contrast = 1.5;
	t->detail = 0;
	t->nature = 0.2;
	t->speed = 0.8;
	t->cooling = 0.65;
	t->limit = 2.2;
	t->rest = 0.12;
	t->swirl = 0;
	t->wave = 0.06;
	t->dullest = 0;
	t->smartest = 0.9;
	t->curve = 3;
	t->school = 0;
}

void fp_set_tuning(fp_engine *e, const fp_tuning *tuning) {
	if (!finite_all(&tuning->density, sizeof *tuning / sizeof(double))) return;
	e->tuning = *tuning;
	e->bend = tuning->curve > 0.01 ? expm1(tuning->curve) : 0;
}

void fp_set_bounds(fp_engine *e, double half_width, double half_height) {
	const double sizes[2] = {half_width, half_height};
	if (!finite_all(sizes, 2) || half_width <= 0 || half_height <= 0) return;
	e->half_width = half_width;
	e->half_height = half_height;
	e->to_col = (COLS - 1.01) / (half_width * 2.4);
	e->to_row = (ROWS - 1.01) / (half_height * 2.4);
}

void fp_set_transform(fp_engine *e, double yaw, double pitch, double scale) {
	const double values[3] = {yaw, pitch, scale};
	if (!finite_all(values, 3)) return;
	e->yaw = yaw;
	e->pitch = pitch;
	e->scale = scale;
}

/* ---- Character ---- */

/* The wit of a particle, dullest..smartest. Rises exponentially with heat (with cold, if
 * inverse): stays low for long, then speeds up toward the end. */
static double wit_at(const fp_engine *e, double heat) {
	const fp_tuning *t = &e->tuning;
	double share = e->inverse ? 1 - heat : heat;
	return t->dullest + (t->smartest - t->dullest) * (e->bend > 0 ? expm1(t->curve * share) / e->bend : share);
}

/* Straying is the opposite of wit: the cleverest never run off; the duller they are, the
 * likelier they leave their place for the aura. Inborn nature decides who goes first. The
 * heat at its own place counts: if the cold far away did, a stray could never return. */
static int strays(const fp_engine *e, uint32_t i) {
	/* The chance to stray is at most 0.27: above that nature, wit need not be checked. */
	if (e->nature[i] >= 0.27) return 0;
	return e->nature[i] < 0.27 * pow(1 - wit_at(e, e->rooted[i]), 0.7);
}

/* ---- Changing shape ---- */

/* When share of all particles are spread evenly over a line, does position k get one? */
static int falls(uint32_t k, uint32_t share, uint32_t all) {
	return ((uint64_t)k + 1) * share / all > (uint64_t)k * share / all;
}

static void begin(fp_engine *e) {
	e->changed = e->goal_time = e->time;
	e->storm = 1;
}

/* The clever pick a place close to them; the others shuffle their places among themselves
 * and so end up on long, needless journeys. */
int fp_morph(fp_engine *e, const fp_shape *shape) {
	if (!shape || shape->count != e->count) return 0;
	const uint32_t count = e->count, active = e->active;
	uint32_t *mine = e->work, *steady = mine + count, *loose = steady + count, *asleep = loose + count;
	if (!neighbours(e->out, count, 4, mine)) return 0;
	/* The active and the strays are spread evenly over the places. Otherwise neighbors would
	 * get neighboring places, leaving gaps in the shape and clumps outside it. */
	uint32_t steadies = 0, looses = 0, sleepers = 0;
	for (uint32_t k = 0; k < count; k++) {
		uint32_t i = mine[k];
		if (i >= active) asleep[sleepers++] = i;
		else if (strays(e, i)) loose[looses++] = i;
		else steady[steadies++] = i;
	}
	uint32_t living = 0, away = 0, slept = 0, stood = 0, losts = 0;
	uint32_t *lost = mine; /* mine is no longer read */
	for (uint32_t k = 0; k < count; k++) {
		uint32_t i;
		if (!falls(k, active, count)) i = asleep[slept++];
		else if (falls(living++, looses, active)) i = loose[away++];
		else i = steady[stood++];
		e->pending[i] = (int32_t)shape->order[k];
		double wit = wit_at(e, e->out[i * 4 + 3]);
		if (wit < 0.3) lost[losts++] = i;
		/* Those with little wit notice late. */
		e->depart[i] = (float)(e->time + fp_random(e) * (0.35 + 1.3 * ((1 - wit) * (1 - wit))));
	}
	for (uint32_t k = losts; k-- > 1;) {
		uint32_t j = (uint32_t)(fp_random(e) * (k + 1));
		int32_t swap = e->pending[lost[k]];
		e->pending[lost[k]] = e->pending[lost[j]];
		e->pending[lost[j]] = swap;
	}
	const size_t row = count * sizeof(float);
	memcpy(e->goal, shape->points, row * 3);
	memcpy(e->goal_aura, shape->aura, row * 3);
	memcpy(e->goal_spin, shape->spin, row);
	memcpy(e->goal_warm, shape->warm, row);
	memcpy(e->goal_edge, shape->edge, row);
	begin(e);
	return 1;
}

void fp_scatter(fp_engine *e) {
	memset(e->goal_aura, 0, e->count * 3 * sizeof(float));
	memset(e->goal_spin, 0, e->count * sizeof(float));
	for (uint32_t i = 0; i < e->count; i++) {
		dust(e, e->goal + i * 3);
		e->goal_warm[i] = e->goal_edge[i] = 0.1f;
		e->pending[i] = (int32_t)i;
		e->depart[i] = (float)(e->time + fp_random(e) * (0.2 + 1.2 * wit_at(e, e->out[i * 4 + 3])));
	}
	begin(e);
}

/* Adopt its place in the waiting shape. */
static void adopt(fp_engine *e, uint32_t i) {
	const uint32_t from = (uint32_t)e->pending[i];
	float *home = e->home + i * 3, *aura = e->aura + i * 3;
	for (int k = 0; k < 3; k++) {
		home[k] = e->goal[from * 3 + k];
		aura[k] = e->goal_aura[from * 3 + k];
	}
	e->warm[i] = e->goal_warm[from];
	e->edge[i] = e->goal_edge[from];
	e->spin[i] = e->goal_spin[from];
	/* Latecomers join the rotation by the shared clock too, or turning lines would smear. */
	turn(e, i, e->spin[i] * (e->time - e->goal_time));
	e->pending[i] = -1;
}

/* ---- Frame ---- */

/* Heat of a particle, 0..1. Slow waves wander over the natural heat of its place, a pulse
 * of warmth spreads from the center, and those far from their place cool down. act adds
 * the heat of motion. */
static double temperature(fp_engine *e, uint32_t i, double away) {
	const fp_tuning *t = &e->tuning;
	const double time = e->time;
	const double x = e->home[i * 3], y = e->home[i * 3 + 1], z = e->home[i * 3 + 2];
	const double drift = sin(x * 2.7 + z * 1.9 + time * 0.55) * sin(y * 2.3 - z * 1.4 - time * 0.43 + 1);
	const double pulse = sin(sqrt(x * x + y * y + z * z) * 5 - time * 1.7);
	const double own = (e->nature[i] - 0.5) * t->nature;
	const double warm = e->warm[i];
	const double body = 0.13 + t->density * pow(warm + (e->edge[i] - warm) * t->detail, t->contrast) + t->wave * (drift + 0.35 * pulse) + own;
	e->rooted[i] = (float)clamp(body, 0.05, 1);
	const double lost = away / 0.7;
	return clamp(body * (1 - t->cooling * (lost < 1 ? lost : 1)), 0.05, 1);
}

/* Rotation (around y, then x) and scale; the second number is always 0, so it is left out. */
static void pose(const fp_engine *e, double m[8]) {
	const double cy = cos(e->yaw) * e->scale, sy = sin(e->yaw) * e->scale;
	const double cp = cos(e->pitch), sp = sin(e->pitch);
	m[0] = cy;
	m[1] = -sy;
	m[2] = -sp * sy;
	m[3] = cp * e->scale;
	m[4] = -sp * cy;
	m[5] = cp * sy;
	m[6] = sp * e->scale;
	m[7] = cp * cy;
}

/* Grid: the wind blows, traces of the crowd fade. */
static void weather(fp_engine *e, double dt) {
	const double time = e->time;
	e->storm *= exp(-dt * 0.9);
	const double forget = exp(-dt * 5);
	/* Blows only while the shape changes; it does not ripple a shape at rest. */
	const double wind = 0.5 * e->storm;
	for (int k = 0; k < CELLS * 3; k++) e->crowd[k] = (float)(e->crowd[k] * forget);
	if (e->storm <= CALM) return;
	for (int r = 0; r < ROWS; r++) {
		const double y = r / e->to_row - e->half_height * 1.2;
		const double a = sin(y * 2.3 + time * 0.31);
		const double b = cos(y * 1.7 - time * 0.23);
		for (int c = 0; c < COLS; c++) {
			const double x = c / e->to_col - e->half_width * 1.2;
			float *air = e->air + (r * COLS + c) * 2;
			air[0] = (float)(wind * (a + 0.6 * sin(y * 5.1 + x * 1.3 - time * 0.5)));
			air[1] = (float)(wind * (b * sin(x * 2.1 + time * 0.27) + 0.6 * cos(x * 4.7 - time * 0.4)));
		}
	}
}

/* Current speed limit: limit while the shape changes, rest while it stands. Speeds up
 * quickly, slows down gently; a new shape in mid-morph continues from where it was. */
static void hurry(fp_engine *e, double dt) {
	const fp_tuning *t = &e->tuning;
	const int moving = e->time - e->changed < TRIP;
	e->pace += ((moving ? 1 : 0) - e->pace) * (1 - exp(-dt * (moving ? 7 : 1.6)));
	const double ease = e->pace * e->pace * (3 - 2 * e->pace);
	const double rest = t->rest < t->limit ? t->rest : t->limit;
	e->cap = rest + (t->limit - rest) * ease;
}

/* One particle's decision. It senses its surroundings, scores each option by its character
 * and takes the highest. Noise is mixed into the scores of those with little wit: they
 * decide wrongly, daydream and take the long way round. */
static void think(fp_engine *e, uint32_t i) {
	const double time = e->time;
	const double *m = e->matrix;
	float *out = e->out + i * 4, *velocity = e->velocity + i * 3, *home = e->home + i * 3;
	const double wit = wit_at(e, out[3]);
	const double folly = 1 - wit;
	const double x = out[0], y = out[1];
	const double social = e->social[i], nerve = e->nerve[i], interest = e->interest[i];

	if (e->pending[i] >= 0 && time >= e->depart[i]) {
		adopt(e, i);
		e->boredom[i] = 0;
		/* Kick at departure: direction is personal plus height, so neighbors form a stream. */
		const double way = social * TAU * (0.35 + 0.65 * folly) + y * 2;
		const double kick = 0.5 + 1.6 * fp_random(e) * (0.4 + folly);
		velocity[0] = (float)(velocity[0] + cos(way) * kick);
		velocity[1] = (float)(velocity[1] + sin(way) * kick);
		velocity[2] = (float)(velocity[2] + (fp_random(e) - 0.5) * 2 * kick);
	}

	/* Current (rotated) position of its place. */
	const double at_x = m[0] * home[0] + m[1] * home[2];
	const double at_y = m[2] * home[0] + m[3] * home[1] + m[4] * home[2];

	/* Senses. */
	const int col = (int)clamp((x + e->half_width * 1.2) * e->to_col, 0, COLS - 1);
	const int row = (int)clamp((y + e->half_height * 1.2) * e->to_row, 0, ROWS - 1);
	float *crowd = e->crowd + (row * COLS + col) * 3;
	const double away = sqrt((at_x - x) * (at_x - x) + (at_y - y) * (at_y - y));
	crowd[0] = (float)((double)crowd[0] + velocity[0]);
	crowd[1] = (float)((double)crowd[1] + velocity[1]);
	crowd[2] = (float)((double)crowd[2] + 1);
	const double others = crowd[2];
	const double flow_x = crowd[0] / others, flow_y = crowd[1] / others;
	double flow = sqrt(flow_x * flow_x + flow_y * flow_y);
	if (flow > 1) flow = 1;

	/* Mood of the region: some parts of the shape look full, others loose. */
	const double patch = 0.5 + 0.5 * sin(x * 3.1 + time * 0.17) * sin(y * 2.7 - time * 0.13 + 1);
	const int roaming = e->mode[i] == FP_ROAM;
	const double boredom = clamp(e->boredom[i] + (roaming ? -0.012 - 0.03 * wit : 0.008 + 0.04 * folly * patch), 0, 1);
	e->boredom[i] = (float)boredom;

	/* Decision. */
	const double noise = 0.5 * folly;
	int mode = FP_HOME;
	double best = 0.62 + 0.6 * wit + fp_random(e) * noise;
	double score = boredom * (0.3 + 0.7 * patch + 1.1 * folly) + (roaming ? 0.3 : 0) + fp_random(e) * noise;
	if (score > best) {
		best = score;
		mode = FP_ROAM;
	}
	score = away > 0.2 ? flow * social * (0.7 + 0.8 * folly) : 0;
	if (score > best) mode = FP_FOLLOW;
	const int stray = strays(e, i);
	if (stray) mode = FP_ROAM;
	e->mode[i] = (uint8_t)mode;

	/* Carrying it out: only the target and motor settings are written; act does the moving. */
	const double loose = 3 + 11 * e->pace; /* pull on a stray: it hurries during a morph too */
	double pull = 14 + 16 * wit;
	double calm = 0.65 + 0.35 * wit; /* 1: stops exactly in place, below: overshoots and comes back */
	double ox = e->soft[i * 2], oy = e->soft[i * 2 + 1], oz = 0;
	if (stray) {
		/* Aura: just outside the shape. Sways along the edge, near and far; most stay close. */
		const double ax = e->aura[i * 3], ay = e->aura[i * 3 + 1], az = e->aura[i * 3 + 2];
		double length = sqrt(ax * ax + ay * ay + az * az);
		if (length == 0) length = 1;
		/* Fans out from the edge, so the surroundings of sharp corners fill up too. */
		const double fan = (social - 0.5) * 2.2;
		const double gone = (0.25 * (interest * interest) * (0.8 + 0.2 * sin(time * 0.6 + fan * 9))) / length;
		const double sway = (0.06 * sin(time * (0.2 + 0.3 * nerve) + nerve * 40)) / length;
		const double ahead = gone * cos(fan);
		const double aside = gone * sin(fan) + sway;
		const double lx = ax * (1 + ahead) - ay * aside;
		const double ly = ay * (1 + ahead) + ax * aside;
		const double lz = az * (1 + ahead) + (nerve - 0.5) * gone * length;
		ox += m[0] * lx + m[1] * lz;
		oy += m[2] * lx + m[3] * ly + m[4] * lz;
		oz = m[5] * lx + m[6] * ly + m[7] * lz;
		pull = loose;
		calm = 1;
	} else if (mode == FP_ROAM) {
		const double a = social * TAU + y * 2 + time * (0.1 + 0.3 * folly);
		const double far = 0.03 + 1.2 * pow(interest, 2.5) * (0.35 + 0.65 * folly);
		ox += cos(a) * far;
		oy += sin(a) * far;
		oz = (nerve - 0.5) * 0.9;
		pull = loose;
		calm = 1;
	} else if (mode == FP_FOLLOW) {
		ox = (x - at_x) * 0.6 + flow_x * 0.35;
		oy = (y - at_y) * 0.6 + flow_y * 0.35;
		pull = 8;
	}
	const double school = e->tuning.school;
	if (school > 0) {
		/* Schooling: every place circles, neighbors almost in step, so streams of particles
		 * turn together like fish. */
		const double turn = time * (0.9 + 0.25 * sin(home[2] * 2)) + at_x * 2.6 + at_y * 1.9 + (social - 0.5) * 0.9;
		const double size = school * (0.7 + 0.6 * nerve);
		ox += cos(turn) * size;
		oy += sin(turn) * size * 0.55;
		oz += sin(turn + 0.8) * size * 0.8;
	}
	e->offset[i * 3] = (float)ox;
	e->offset[i * 3 + 1] = (float)oy;
	e->offset[i * 3 + 2] = (float)oz;
	e->drive[i * 4] = (float)pull;
	e->drive[i * 4 + 1] = (float)(2 * sqrt(pull) * calm);
	e->drive[i * 4 + 2] = (float)(0.5 + 0.5 * wit);
	e->heat[i] = (float)temperature(e, i, away);
}

/* Everyone moves. Hot loop: fixed cost per particle. */
static void act(fp_engine *e, double dt) {
	const double left = e->half_width * 1.2, top = e->half_height * 1.2;
	const double to_col = e->to_col, to_row = e->to_row;
	const double m0 = e->matrix[0], m2 = e->matrix[1], m3 = e->matrix[2], m4 = e->matrix[3];
	const double m5 = e->matrix[4], m6 = e->matrix[5], m7 = e->matrix[6], m8 = e->matrix[7];
	const double s0 = e->sway[0], s2 = e->sway[1], s3 = e->sway[2], s4 = e->sway[3];
	const double s5 = e->sway[4], s6 = e->sway[5], s7 = e->sway[6], s8 = e->sway[7];
	const double gain = e->tuning.speed;
	const double limit = e->cap, most = limit * limit;
	const double swirl = e->tuning.swirl * e->pace;
	const int windy = e->storm > CALM;
	const double warm = 1 - exp(-dt * 10);
	const double cool = 1 - exp(-dt * 2.5); /* heats up fast, cools down slowly */
	const float *air = e->air;
	int swaying = 0;
	for (int k = 0; k < 8; k++) if (e->sway[k] != 0) swaying = 1;

	for (uint32_t i = 0; i < e->active; i++) {
		float *out = e->out + (size_t)i * 4, *velocity = e->velocity + (size_t)i * 3;
		float *home = e->home + (size_t)i * 3;
		const float *offset = e->offset + (size_t)i * 3, *drive = e->drive + (size_t)i * 4;
		const double x = out[0], y = out[1], z = out[2];
		double hx = home[0], hy = home[1];
		const double hz = home[2];
		/* Turning place: the particle knows its speed too, or it would always lag behind. */
		const double w = e->spin[i];
		double along_x = 0, along_y = 0, in_x = 0, in_y = 0;
		if (w != 0) {
			float *aura = e->aura + (size_t)i * 3;
			hx -= hy * w * dt;
			hy += hx * w * dt;
			home[0] = (float)hx;
			home[1] = (float)hy;
			aura[0] = (float)(aura[0] - aura[1] * w * dt);
			aura[1] = (float)(aura[1] + aura[0] * w * dt);
			along_x = -m0 * hy * w;
			along_y = (m4 * hx - m3 * hy) * w;
			/* Centripetal acceleration: without it everyone drifts outward by a different amount. */
			in_x = -m0 * hx * w * w;
			in_y = -(m3 * hx + m4 * hy) * w * w;
		}

		/* Read the air (bilinear, so the grid stays invisible). Skipped once the wind has died. */
		double wind_x = 0, wind_y = 0;
		if (windy) {
			const double gx = clamp((x + left) * to_col, 0, COLS - 1.01);
			const double gy = clamp((y + top) * to_row, 0, ROWS - 1.01);
			const int c = (int)gx, r = (int)gy;
			const double fx = gx - c, fy = gy - r;
			const float *a = air + (r * COLS + c) * 2, *b = a + COLS * 2;
			const double w11 = fx * fy, w10 = fx - w11, w01 = fy - w11, w00 = 1 - fx - w01;
			wind_x = a[0] * w00 + a[2] * w10 + b[0] * w01 + b[2] * w11;
			wind_y = a[1] * w00 + a[3] * w10 + b[1] * w01 + b[3] * w11;
		}

		/* Head for the target; when far, the pull is capped by reach, so speed is constant. */
		double dx = m0 * hx + m2 * hz + offset[0] - x;
		double dy = m3 * hx + m4 * hy + m5 * hz + offset[1] - y;
		double dz = m6 * hx + m7 * hy + m8 * hz + offset[2] - z;
		const double far = dx * dx + dy * dy + dz * dz;
		const double reach = drive[2];
		if (far > reach * reach) {
			const double s = reach / sqrt(far);
			dx *= s;
			dy *= s;
			dz *= s;
		}
		if (swirl > 0.01) {
			/* Far ones are also pulled sideways, straightening as they near: they arrive in a spiral. */
			const double bend = swirl * (far < 1 ? sqrt(far) : 1);
			const double straight = dx;
			dx -= dy * bend;
			dy += straight * bend;
		}
		const double pull = drive[0], drag = drive[1], light = drive[3];
		const double brake = 1 / (1 + drag * dt);
		double vx = (velocity[0] + (dx * pull + wind_x * light + along_x * drag + in_x) * dt) * brake;
		double vy = (velocity[1] + (dy * pull + wind_y * light + along_y * drag + in_y) * dt) * brake;
		double vz = (velocity[2] + dz * pull * dt) * brake;
		/* Speed limit. The speed of a turning place or shape is not counted, or none could keep up. */
		double base_x = along_x, base_y = along_y, base_z = 0;
		if (swaying) {
			base_x += s0 * hx + s2 * hz;
			base_y += s3 * hx + s4 * hy + s5 * hz;
			base_z = s6 * hx + s7 * hy + s8 * hz;
		}
		const double own_x = vx - base_x, own_y = vy - base_y, own_z = vz - base_z;
		const double own = own_x * own_x + own_y * own_y + own_z * own_z;
		if (own > most) {
			const double s = limit / sqrt(own);
			vx = base_x + own_x * s;
			vy = base_y + own_y * s;
			vz = base_z + own_z * s;
		}
		velocity[0] = (float)vx;
		velocity[1] = (float)vy;
		velocity[2] = (float)vz;
		out[0] = (float)(x + vx * dt);
		out[1] = (float)(y + vy * dt);
		out[2] = (float)(z + vz * dt);

		/* Motion heats: natural heat at rest, the hot end of the scale as it speeds up. */
		const double speed = sqrt(vx * vx + vy * vy + vz * vz) / FAST;
		const double rush = sqrt(speed > 1 ? 1 : speed);
		const double push = gain * rush * sqrt(rush);
		const double heat = e->heat[i];
		const double change = heat + (1 - heat) * (push > 1 ? 1 : push) - out[3];
		out[3] = (float)(out[3] + change * (change > 0 ? warm : cool));
	}
}

void fp_set_active(fp_engine *e, uint32_t active) {
	active = active < 1 ? 1 : active > e->count ? e->count : active;
	/* A turning place does not advance while asleep: on falling asleep it is turned back to
	 * zero on the shared clock, on waking to now. Else a second watch hand would lag behind. */
	for (uint32_t i = active; i < e->active; i++) turn(e, i, -e->spin[i] * e->time);
	const double *m = e->matrix;
	for (size_t i = e->active; i < active; i++) {
		turn(e, (uint32_t)i, e->spin[i] * e->time);
		if (e->pending[i] >= 0 || !e->posed) continue;
		/* Sleepers were invisible: appear right in place instead of crawling from the old one. */
		const float *home = e->home + i * 3, *offset = e->offset + i * 3;
		float *out = e->out + i * 4;
		out[0] = (float)(m[0] * home[0] + m[1] * home[2] + offset[0]);
		out[1] = (float)(m[2] * home[0] + m[3] * home[1] + m[4] * home[2] + offset[1]);
		out[2] = (float)(m[5] * home[0] + m[6] * home[1] + m[7] * home[2] + offset[2]);
		memset(e->velocity + i * 3, 0, 3 * sizeof(float));
	}
	e->active = active;
}

void fp_step(fp_engine *e, double dt) {
	if (!(dt > 0)) return;
	if (dt > 1.0 / 30) dt = 1.0 / 30;
	e->time += dt;
	weather(e, dt);
	hurry(e, dt);
	double now[8];
	pose(e, now);
	int leap = !e->posed;
	for (int k = 0; k < 8; k++) {
		e->sway[k] = (now[k] - e->matrix[k]) / dt;
		if (e->sway[k] > 3 || e->sway[k] < -3) leap = 1;
		e->matrix[k] = now[k];
	}
	e->posed = 1;
	/* If the pose changed suddenly, it is a jump, not a rotation; it does not count as speed. */
	if (leap) memset(e->sway, 0, sizeof e->sway);
	e->quota += (double)e->active * THINKS * dt;
	uint32_t turns = (uint32_t)e->quota;
	if (turns > e->active) turns = e->active;
	e->quota -= turns;
	while (turns-- > 0) {
		if (e->cursor >= e->active) e->cursor = 0;
		think(e, e->cursor++);
	}
	act(e, dt);
}

void fp_settle(fp_engine *e) {
	double m[8];
	pose(e, m);
	for (uint32_t i = 0; i < e->count; i++) {
		if (e->pending[i] >= 0) {
			adopt(e, i);
			if (i >= e->active) turn(e, i, -e->spin[i] * e->time); /* asleep: see fp_set_active */
		}
		e->mode[i] = FP_HOME;
		for (int k = 0; k < 3; k++) {
			e->velocity[i * 3 + k] = 0;
			e->offset[i * 3 + k] = k < 2 ? e->soft[i * 2 + k] : 0;
		}
		const double x = e->home[i * 3], y = e->home[i * 3 + 1], z = e->home[i * 3 + 2];
		float *out = e->out + (size_t)i * 4;
		out[0] = (float)(m[0] * x + m[1] * z + e->offset[i * 3]);
		out[1] = (float)(m[2] * x + m[3] * y + m[4] * z + e->offset[i * 3 + 1]);
		out[2] = (float)(m[5] * x + m[6] * y + m[7] * z);
		out[3] = (float)temperature(e, i, 0);
	}
}

void fp_census(const fp_engine *e, uint32_t counts[FP_MODES]) {
	for (int k = 0; k < FP_MODES; k++) counts[k] = 0;
	for (uint32_t i = 0; i < e->active; i++) counts[e->mode[i]]++;
}
