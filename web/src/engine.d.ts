/** Motion settings. Ranges and effects: docs/settings.md */
export interface Tuning {
	/** Heat of crowded places. Default 0.6 */
	density: number;
	/** Higher heats only the most crowded places. Default 1.5 */
	contrast: number;
	/** How closely heat follows fine detail, 0..1. Default 0 */
	detail: number;
	/** Inborn heat difference between neighboring particles. Default 0.2 */
	nature: number;
	/** Heat of motion. Default 0.8 */
	speed: number;
	/** Cooling of particles far from their place, 0..1. Default 0.65 */
	cooling: number;
	/** Top speed while the shape changes, units/s. Default 2.2 */
	limit: number;
	/** Top speed while the shape stands still, units/s. Default 0.12 */
	rest: number;
	/** Whirl in the path of a morph. Default 0 */
	swirl: number;
	/** Wave of color moving over the shape. Default 0.06 */
	wave: number;
	/** Cleverness of the dullest particle, 0..1. Default 0 */
	dullest: number;
	/** Cleverness of the cleverest particle, 0..1. Default 0.9 */
	smartest: number;
	/** Higher leaves cleverness only to the extremes. Default 3 */
	curve: number;
	/** Particles circle around their place in streams, like fish. Radius in units. Default 0 */
	school: number;
}

declare const prepared: unique symbol;
/** A shape made by `prepare`. Valid only in the engine that prepared it. */
export type Prepared = number & { readonly [prepared]: true };

export const TUNING: Readonly<Tuning>;
export const HOME: 0;
export const ROAM: 1;
export const FOLLOW: 2;
export const MODES: 3;

/** The engine alone: it only computes and needs no DOM. Units: 1 = roughly half the size of the shape, y down, z toward the viewer. */
export class Engine {
	constructor(options?: { count?: number; seed?: number });
	/** x, y, z, heat (0..1), ... Do not store it; read it again every frame. */
	get out(): Float32Array;
	readonly count: number;
	readonly tuning: Tuning;
	get time(): number;
	/** Number of particles processed, 1..count. */
	active: number;
	/** true: cold particles are clever. */
	inverse: boolean;
	/** The engine's seeded random number, 0..1. */
	random: () => number;
	/** points: x, y, z, ... spin: radians/s per point. heat: 0..1 per point; without it, crowded places are hot. Throws on empty or non-finite points. */
	prepare(points: Float32Array | number[], spin?: Float32Array | number[], heat?: Float32Array | number[]): Prepared;
	release(shape: Prepared): void;
	morph(shape: Prepared): void;
	scatter(): void;
	/** Advances by dt seconds; counts as 1/30 at most. */
	step(dt: number): void;
	settle(): void;
	setBounds(halfWidth: number, halfHeight: number): void;
	setTuning(tuning: Partial<Tuning>): void;
	setTransform(yaw: number, pitch: number, scale?: number): void;
	/** [home, roaming, following] */
	census(): [number, number, number];
}
