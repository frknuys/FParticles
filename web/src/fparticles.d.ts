import { Engine, TUNING, type Tuning } from './engine.js';
import * as shapes from './shapes.js';
import type { Points, ShapeMaker } from './shapes.js';

export { Engine, TUNING, shapes };
export type { Tuning, Points, ShapeMaker };

/** 0..255 */
export type RGB = readonly [number, number, number] | readonly number[];

/** Look settings. Ranges: docs/settings.md */
export interface Look {
	/** Number of particles. Read only at creation. */
	count: number;
	/** Particle diameter in pixels. Read only at creation. */
	size: number;
	/** 0: the edge of a particle cools off, 1: it fades without changing color. */
	crisp: number;
	/** Light spilling into the surroundings; 0 turns it off. */
	glow: number;
	/** Strength of the hologram lines, 0..1; 0 turns them off. */
	scan: number;
	/** Width of a woven stitch in pixels; 0 turns it off. */
	stitch: number;
	/** How long light trails last, in seconds; 0 turns them off. */
	trail: number;
	/** true: the engine's x and y with no depth or view effects. */
	plain: boolean;
	/** How much the far side of a solid object is hidden, 0..1. */
	solid: number;
	/** Bad reception: slipping bands, flicker and snow, 0..1; 0 turns it off. */
	glitch: number;
	/** Cone of light from a projector below; 0 turns it off. */
	beam: number;
	/** 1: every particle is a fish that turns where it swims. */
	fish: number;
	/** 1: every particle is a star, in front of the Milky Way. */
	star: number;
	/** Background color. */
	ground: RGB;
	/** At least 2 evenly spaced colors from cold to hot. */
	palette: readonly RGB[];
}

export type Profile = Partial<Tuning & Look>;
export type ProfileName = 'smoke' | 'hologram' | 'hologram2' | 'ink' | 'contour' | 'firefly' | 'kilim' | 'exposure' | 'shoal' | 'cosmos' | 'plain';

export const profiles: Record<ProfileName, Profile>;
export const THERMAL: RGB[];
/** A 256-color rgba table from color stops. */
export function colorTable(stops: readonly RGB[]): Uint8Array;

export interface Options {
	/** Default 'smoke' */
	profile?: ProfileName | Profile;
	/** From the profile if omitted; at most 36,000 on small screens. */
	count?: number;
	size?: number;
	/** Engine time allowed per frame, ms. When exceeded, fewer particles are processed. Default 9 */
	budget?: number;
	palette?: readonly RGB[];
	/** Center of the shape, as a fraction of the canvas. Default [0.5, 0.5] */
	center?: [number, number];
	seed?: number;
}

export interface Pose {
	/** radians */
	yaw?: number;
	/** radians */
	pitch?: number;
	scale?: number;
}

/** Draws the engine on a canvas with WebGL 2. Starts at creation and runs its own draw loop. */
export class FParticles {
	constructor(canvas: HTMLCanvasElement, options?: Options);
	readonly engine: Engine;
	/** fps, engine time (ms), particles processed. */
	readonly stats: { fps: number; engine: number; active: number };
	/** Called every frame; turns the shape. */
	pose: (time: number) => Pose;
	/** Prepares a shape. Adding the same name again replaces the old one. */
	add(name: string, shape: Points | ShapeMaker): this;
	/** Morphs to a shape that was added. */
	morph(name: string): this;
	scatter(): this;
	/** Name: applies the whole profile. Object: changes only what is given. count and size do not change. */
	setProfile(profile: ProfileName | Profile): this;
	setTuning(tuning: Partial<Tuning>): this;
	setPalette(stops: readonly RGB[]): this;
	/** true: cold particles are clever. */
	setInverse(inverse: boolean): this;
	destroy(): void;
}
