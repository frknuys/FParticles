/*
 * FParticles core: computes the position and heat of particles, draws nothing.
 * Depends only on the C standard library (malloc, free, math).
 *
 * Units: 1 = roughly half the size of the shape. Center (0, 0), x right, y DOWN, z toward
 * the viewer.
 *
 * Usage:
 *   fp_engine *e = fp_create(96000, 1);
 *   fp_shape *s = fp_shape_create(e, points, total, NULL, NULL);
 *   fp_morph(e, s);
 *   every frame: fp_step(e, dt); draw the array fp_out(e).
 *
 * Use an engine from one thread at a time.
 */
#ifndef FPARTICLES_H
#define FPARTICLES_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct fp_engine fp_engine;
typedef struct fp_shape fp_shape;

/* What a particle is currently doing. */
enum { FP_HOME = 0, FP_ROAM = 1, FP_FOLLOW = 2, FP_MODES = 3 };

/* Settings of motion and heat. Defaults: fp_tuning_default. Ranges: docs/settings.md. */
typedef struct fp_tuning {
	double density;  /* heat of crowded places */
	double contrast; /* curve from crowding to heat: higher heats only the most crowded */
	double detail;   /* how closely crowding is measured: 0 wide, 1 narrow (edges cool too) */
	double nature;   /* inborn heat difference between neighboring particles */
	double speed;    /* heat of motion */
	double cooling;  /* cooling of particles far from their place, 0..1 */
	double limit;    /* top speed while the shape changes, units/s */
	double rest;     /* top speed while the shape stands still; eases between the two */
	double swirl;    /* whirl added to the path of a morph: 0 straight, higher curlier */
	double wave;     /* wave of color moving over the shape; 0 turns it off */
	double dullest;  /* cleverness of the dullest particle, 0..1 */
	double smartest; /* cleverness of the cleverest particle, 0..1 */
	double curve;    /* exponential rise of cleverness: 0 straight line, higher comes later */
	double school;   /* particles circle around their place in streams, like fish; 0 turns it off */
} fp_tuning;

/* Creates an engine. Same seed, same swarm. NULL if count is 0 or above 16000000, or if
 * memory runs out. */
fp_engine *fp_create(uint32_t count, uint32_t seed);
void fp_destroy(fp_engine *engine);

/* OUTPUT: 4 numbers per particle: x, y, z, heat (0..1). The address stays the same for the
 * life of the engine and is a multiple of 16. Draw only the first fp_active particles. */
const float *fp_out(const fp_engine *engine);
uint32_t fp_count(const fp_engine *engine);
double fp_time(const fp_engine *engine);

/* Number of particles processed, 1..count. Lowering it thins the shape without breaking it. */
uint32_t fp_active(const fp_engine *engine);
void fp_set_active(fp_engine *engine, uint32_t active);

void fp_tuning_default(fp_tuning *tuning);
/* A tuning, bounds or transform containing a non-finite number (NaN, infinity) is ignored. */
void fp_set_tuning(fp_engine *engine, const fp_tuning *tuning);

/* Half the width and half the height of the visible area, greater than 0. */
void fp_set_bounds(fp_engine *engine, double half_width, double half_height);
/* Pose of the shape: rotation around y, then x (radians), and scale. */
void fp_set_transform(fp_engine *engine, double yaw, double pitch, double scale);
/* 0: hot particles are clever. 1: cold particles are clever. */
void fp_set_inverse(fp_engine *engine, int inverse);

/* Prepares total points (x, y, z; each should be within -1.6..1.6) once; every morph after
 * that is cheap. spin: NULL, or a rotation speed per point in radians/s. heat: NULL, or the
 * natural heat of each point, 0..1 (for example its brightness in a lit scene); if NULL,
 * crowded places are hot. Returns NULL if there are no points, a number is not finite, or
 * memory runs out. The shape can be used by any engine with the same number of particles. */
fp_shape *fp_shape_create(fp_engine *engine, const float *points, uint32_t total, const float *spin,
	const float *heat);
/* The engine copies the shape: it can be destroyed any time after fp_morph. */
void fp_shape_destroy(fp_shape *shape);

/* Morph to a shape. Returns 0 and does nothing if the particle counts do not match. */
int fp_morph(fp_engine *engine, const fp_shape *shape);
/* Let go of the shape and turn to dust. */
void fp_scatter(fp_engine *engine);
/* Advance by dt seconds (counts as 1/30 at most). */
void fp_step(fp_engine *engine, double dt);
/* Skip the motion; everyone takes their place (for a reduced-motion preference). */
void fp_settle(fp_engine *engine);

/* How many particles are in each mode. */
void fp_census(const fp_engine *engine, uint32_t counts[FP_MODES]);
/* The engine's seeded random number, 0..1. Useful when generating shapes. */
double fp_random(fp_engine *engine);

#ifdef __cplusplus
}
#endif
#endif
