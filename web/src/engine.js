/**
 * The web face of the FParticles engine. All computation is in core/fparticles.c; this
 * calls its WebAssembly version. Knows nothing of the DOM or WebGL.
 *
 * Units: 1 = roughly half the size of the shape. Center (0, 0), x right, y DOWN, z toward the viewer.
 */
import code from './core.wasm.js';

export const HOME = 0; // go to its place in the shape / stay there
export const ROAM = 1; // bored, wandering
export const FOLLOW = 2; // caught in the flow of the crowd
export const MODES = 3;

const PAGE = 65536;
const STACK = PAGE; // stack: after the 4 KB of static data, up to the end of the first page
const core = new WebAssembly.Module(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)));

/** Every engine has its own memory; it goes away with the engine. */
function load() {
	const memory = new WebAssembly.Memory({ initial: 2, maximum: 65536 });
	const { sin, cos, exp, expm1, log, pow } = Math;
	const { exports } = new WebAssembly.Instance(core, {
		env: {
			__linear_memory: memory,
			__stack_pointer: new WebAssembly.Global({ value: 'i32', mutable: true }, STACK),
			sin, cos, exp, expm1, log, pow,
		},
	});
	exports.fp_heap(STACK);
	return { memory, ...exports };
}

/** Fields of fp_tuning, in the same order as in C. Meanings: core/include/fparticles.h. */
const FIELDS = ['density', 'contrast', 'detail', 'nature', 'speed', 'cooling', 'limit', 'rest', 'swirl', 'wave', 'dullest', 'smartest', 'curve', 'school'];

/** Default settings of heat, and so of color and wit. Change them with setTuning. */
export const TUNING = (() => {
	const c = load();
	const at = c.fp_alloc(FIELDS.length * 8);
	c.fp_tuning_default(at);
	const values = new Float64Array(c.memory.buffer, at, FIELDS.length);
	return Object.freeze(Object.fromEntries(FIELDS.map((name, k) => [name, values[k]])));
})();

export class Engine {
	#c = load();
	#engine;
	#room; // where settings and the census are written
	#out;
	#inverse = false;

	constructor({ count = 96000, seed = 1 } = {}) {
		this.#engine = Number.isInteger(count) && count > 0 ? this.#c.fp_create(count, seed) : 0;
		if (!this.#engine) throw new Error(`FParticles: cannot create ${count} particles`);
		this.#room = this.#c.fp_alloc(FIELDS.length * 8);
		this.count = count;
		this.tuning = { ...TUNING };
		/** The engine's seeded random number, 0..1. */
		this.random = () => this.#c.fp_random(this.#engine);
	}

	/** OUTPUT: x, y, z, heat (0..1) for every particle. Do not store it; read it again every frame. */
	get out() {
		// When memory grows, the old view becomes empty; then a new one is made.
		if (this.#out?.buffer !== this.#c.memory.buffer) {
			this.#out = new Float32Array(this.#c.memory.buffer, this.#c.fp_out(this.#engine), this.count * 4);
		}
		return this.#out;
	}

	get time() {
		return this.#c.fp_time(this.#engine);
	}

	/** Number of particles processed. Lowering it thins the shape without breaking it. */
	get active() {
		return this.#c.fp_active(this.#engine);
	}

	set active(active) {
		this.#c.fp_set_active(this.#engine, active);
	}

	/** false: hot particles are clever. true: cold particles are clever. Colors do not change. */
	get inverse() {
		return this.#inverse;
	}

	set inverse(inverse) {
		this.#inverse = Boolean(inverse);
		this.#c.fp_set_inverse(this.#engine, this.#inverse ? 1 : 0);
	}

	/** Half the width and half the height of the visible area. */
	setBounds(halfWidth, halfHeight) {
		this.#c.fp_set_bounds(this.#engine, halfWidth, halfHeight);
	}

	/** Change some or all of the settings (see TUNING). */
	setTuning(tuning) {
		for (const [name, value] of Object.entries(tuning)) {
			if (!FIELDS.includes(name)) throw new Error(`FParticles: there is no setting named "${name}"`);
			if (!Number.isFinite(value)) throw new Error(`FParticles: ${name} must be a finite number`);
		}
		Object.assign(this.tuning, tuning);
		new Float64Array(this.#c.memory.buffer, this.#room, FIELDS.length).set(FIELDS.map((name) => this.tuning[name]));
		this.#c.fp_set_tuning(this.#engine, this.#room);
	}

	setTransform(yaw, pitch, scale = 1) {
		this.#c.fp_set_transform(this.#engine, yaw, pitch, scale);
	}

	/**
	 * Prepares points (x, y, z) once; every morph after that is cheap.
	 * spin (optional): rotation speed of each point, clockwise, radians/s.
	 * heat (optional): natural heat of each point, 0..1; without it, crowded places are hot.
	 */
	prepare(points, spin, heat) {
		const c = this.#c;
		const total = Math.floor(points.length / 3);
		if (!total) throw new Error('FParticles: the shape has no points');
		if (spin && spin.length < total) throw new Error('FParticles: spin is shorter than the number of points');
		if (heat && heat.length < total) throw new Error('FParticles: heat is shorter than the number of points');
		const at = c.fp_alloc(total * 20);
		if (!at) throw new Error('FParticles: not enough memory for the shape');
		const room = new Float32Array(c.memory.buffer, at, total * 5);
		room.set(points.length === total * 3 ? points : points.slice(0, total * 3));
		if (spin) room.set(spin.length === total ? spin : spin.slice(0, total), total * 3);
		if (heat) room.set(heat.length === total ? heat : heat.slice(0, total), total * 4);
		const shape = c.fp_shape_create(this.#engine, at, total, spin ? at + total * 12 : 0, heat ? at + total * 16 : 0);
		c.fp_free(at);
		if (!shape) throw new Error('FParticles: cannot prepare the shape (non-finite point or not enough memory)');
		return shape;
	}

	/** Frees a prepared shape. Safe even if the engine has morphed to it. */
	release(shape) {
		this.#c.fp_shape_destroy(shape);
	}

	/** Morph to a prepared shape. */
	morph(shape) {
		if (!this.#c.fp_morph(this.#engine, shape)) throw new Error('FParticles: cannot morph to the shape');
	}

	/** Let go of the shape and turn to dust. */
	scatter() {
		this.#c.fp_scatter(this.#engine);
	}

	step(dt) {
		this.#c.fp_step(this.#engine, dt);
	}

	/** Skip the motion: everyone takes their place (for prefers-reduced-motion). */
	settle() {
		this.#c.fp_settle(this.#engine);
	}

	/** How many particles are in each mode. */
	census() {
		this.#c.fp_census(this.#engine, this.#room);
		return [...new Uint32Array(this.#c.memory.buffer, this.#room, MODES)];
	}
}
