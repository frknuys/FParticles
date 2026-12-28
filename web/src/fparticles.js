/**
 * The FParticles library: draws the positions and heat computed by the engine with
 * WebGL 2. No decision about motion or color is made here.
 */
import { Engine, TUNING } from './engine.js';
import * as profiles from './profiles.js';

const { THERMAL, ...PROFILES } = profiles;
export { Engine, TUNING, THERMAL, PROFILES as profiles };
export * as shapes from './shapes.js';

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 grain; // output of the engine: x, y, z, heat (0..1)
layout(location = 1) in vec4 before; // the same particle a few frames ago
uniform vec2 size, view, center, pixels;
uniform float scale, point, cell, solid, fish, star, time, glitch;
uniform bool plain, masking;
uniform highp sampler2D front; // depth of the nearest surface, for hiding the far side
out float value;
flat out vec4 swim; // fish: direction, length, tail; stars: brightness, rays, size of the core

vec2 place(vec3 at) {
	float w = clamp(at.z, -2.0, 1.6);
	return at.xy * scale / (1.0 - w * 0.16) - view * w * min(size.x, size.y) * 0.024;
}
float depth(float z) {
	return (1.6 - clamp(z, -2.0, 1.6)) / 3.6;
}

void main() {
	float w = clamp(grain.z, -2.0, 1.6);
	vec2 p = place(grain.xyz);
	if (glitch > 0.0) {
		// Bad reception: now and then a few bands of the picture slip sideways.
		float beat = floor(time * 11.0);
		float band = floor(p.y / 13.0);
		float luck = fract(sin(band * 12.9898 + beat * 78.233) * 43758.5453);
		float storm = step(0.72, fract(sin(floor(time * 1.7) * 91.7) * 4375.85));
		p.x += glitch * (step(0.93 - storm * 0.12, luck) * (luck - 0.96) * 420.0 + sin(p.y * 0.9 + time * 40.0) * 0.7);
	}
	p += center;
	// Single channel: the value from the engine. Distant particles look slightly colder.
	value = grain.w * clamp(1.0 + w * 0.3, 0.7, 1.1);
	gl_Position = vec4(p / size * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
	gl_PointSize = point;
	swim = vec4(1.0, 0.0, 1.0, 0.0);
	if (masking) {
		// Only depth is written: each particle stands for a patch of surface. Cold dust is not surface.
		gl_Position.z = (depth(grain.z) + (grain.w < 0.07 ? 1.0 : 0.0)) * 2.0 - 1.0;
		return;
	}
	float shown = 1.0;
	if (solid > 0.0) {
		vec2 at = clamp(p / size, 0.0, 0.999);
		float nearest = texelFetch(front, ivec2(vec2(at.x, 1.0 - at.y) * vec2(textureSize(front, 0))), 0).r;
		shown = 1.0 - solid * smoothstep(0.02, 0.04, depth(grain.z) - nearest);
		value *= shown;
	}
	if (fish > 0.0) {
		vec2 way = place(grain.xyz) - place(before.xyz);
		float depthwise = (grain.z - before.z) * scale;
		float id = fract(float(gl_VertexID) * 0.618034);
		float speed = length(way);
		vec2 to = speed > 0.001 ? way / speed : vec2(id > 0.5 ? 1.0 : -1.0, 0.0);
		// Swimming toward or away from the viewer, a fish looks shorter.
		swim = vec4(to, max(0.5, speed / max(length(vec2(speed, depthwise)), 0.001)), time * (7.0 + 5.0 * id) + id * 40.0);
		gl_PointSize = point * (0.65 + 0.6 * id) * (1.0 + 0.28 * w);
	}
	if (star > 0.0) {
		// Like the real sky: most stars are faint, a few are bright, and each has its own temperature.
		float id = fract(float(gl_VertexID) * 0.618034);
		float luck = fract(sin(float(gl_VertexID) * 0.7391) * 4375.8545);
		float warm = fract(sin(float(gl_VertexID) * 1.3717) * 2718.2818) * 2.0 - 1.0;
		float great = smoothstep(0.98, 1.0, luck) * luck;
		float twinkle = 1.0 - 0.4 * star * pow(0.5 + 0.5 * sin(time * (1.5 + 5.0 * id) + id * 90.0), 2.0);
		float light = clamp((0.15 + 1.1 * value) * (0.1 + 0.75 * pow(id, 4.0)) + great * 0.75, 0.0, 1.0) * twinkle * shown;
		value = clamp(0.5 + 0.5 * sign(warm) * pow(abs(warm), 0.9) + (grain.w - 0.4) * 0.25, 0.0, 1.0);
		gl_PointSize = point * (3.2 + 2.0 * id * id + great * 20.0);
		swim = vec4(light, great * 0.6, point * (1.15 + 0.5 * great) / gl_PointSize, 0.0);
	}
	if (plain) {
		// Plain: the engine's x and y as they are; no depth, view or cooling.
		value = grain.w;
		gl_Position.xy = (grain.xy * scale + center) / size * vec2(2.0, -2.0) + vec2(-1.0, 1.0);
	}
	if (cell > 0.0) {
		// Weaving: the particle sits on the nearest stitch and fills it.
		vec2 at = (floor((gl_Position.xy * 0.5 + 0.5) * pixels / cell) + 0.5) * cell;
		gl_Position.xy = at / pixels * 2.0 - 1.0;
		gl_PointSize = cell;
	}
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in float value;
flat in vec4 swim;
uniform float crisp;
uniform highp float fish, star;
uniform bool square;
out vec4 color; // red: heat, green: brightness
void main() {
	if (square) {
		color = vec4(value, 1.0, 0.0, 1.0);
		return;
	}
	if (fish > 0.0) {
		// A fish seen from the side, turned to where it swims; the tail beats.
		vec2 q = gl_PointCoord * 2.0 - 1.0;
		q = vec2(dot(q, swim.xy), dot(q, vec2(-swim.y, swim.x))) / vec2(swim.z, 1.0);
		q.y += sin(q.x * 3.2 + swim.w) * 0.09 * (0.8 - q.x);
		float along = (q.x + 0.55) / 1.45;
		float body = along > 0.0 && along < 1.0 ? 0.25 * sqrt(sin(3.1416 * pow(along, 0.75))) : 0.0;
		float tail = q.x < -0.42 && q.x > -0.98 + abs(q.y) * -0.1 + 0.22 * (1.0 - abs(q.y) * 3.0) ? (-0.36 - q.x) * 0.62 : 0.0;
		float wide = max(body, tail);
		if (abs(q.y) > wide) discard;
		float up = q.y * (swim.x < 0.0 ? -1.0 : 1.0); // the back is dark, the belly silver
		float skin = 0.62 + 0.5 * smoothstep(-0.12, 0.16, up);
		if (distance(q, vec2(0.62, -0.04 * sign(swim.x))) < 0.07) skin = 0.1;
		color = vec4(value * skin, 1.0, 0.0, 1.0);
		return;
	}
	if (star > 0.0) {
		// Core, halo and, for the brightest stars, the rays a telescope would show.
		vec2 q = abs(gl_PointCoord * 2.0 - 1.0);
		float d = length(q);
		if (d > 1.0) discard;
		float k = d / swim.z;
		float ray = (exp(-q.y / swim.z * 3.0) * pow(1.0 - q.x, 3.0) + exp(-q.x / swim.z * 3.0) * pow(1.0 - q.y, 3.0)) * swim.y * 0.7;
		float light = swim.x * min(exp(-k * k) + 0.25 * (1.0 - d) * (1.0 - d) / (1.0 + 0.3 * k * k) + ray, 1.0);
		color = vec4(value * light, light, 0.0, 1.0);
		return;
	}
	float r = length(gl_PointCoord - 0.5) * 2.0;
	if (r > 1.0) discard;
	float edge = smoothstep(1.0, 0.6, r);
	color = vec4(value * mix(edge, 1.0, crisp), mix(1.0, edge, crisp), 0.0, 1.0);
}`;

const SCREEN = `#version 300 es
void main() {
	vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
	gl_Position = vec4(p, 0.0, 1.0);
}`;

/** Light trail: the previous frame is not cleared but reduced by this color. */
const FADE = `#version 300 es
precision mediump float;
out vec4 color;
void main() {
	color = vec4(1.0 / 255.0);
}`;

/** Every pixel (0..255) of the single-channel image gets its color on the scale. */
const COLORIZE = `#version 300 es
precision highp float;
uniform sampler2D heat, scale;
uniform float glow, scan, time, ratio, cell, glitch, beam, star, sea, scale1;
uniform vec2 middle;
uniform vec3 ground;
out vec4 color;
vec3 tint(float value) {
	return texelFetch(scale, ivec2(int(clamp(value, 0.0, 1.0) * 255.0 + 0.5), 0), 0).rgb;
}
float hash(vec2 p) {
	return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}
float cloud(vec2 p) {
	float sum = 0.0, part = 0.5;
	for (int i = 0; i < 5; i++) {
		sum += noise(p) * part;
		p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
		part *= 0.5;
	}
	return sum;
}
/** Distant stars, one or none in each square; share: how many squares have one. */
vec3 field(vec2 p, float share) {
	vec2 cell_ = floor(p);
	float luck = hash(cell_);
	if (luck > share) return vec3(0.0);
	vec2 at = vec2(hash(cell_ + 11.0), hash(cell_ + 23.0)) * 0.7 + 0.15;
	float light = pow(hash(cell_ + 37.0), 4.0);
	float d = length(fract(p) - at) * 4.5;
	return mix(vec3(1.0, 0.8, 0.62), vec3(0.72, 0.83, 1.0), hash(cell_ + 51.0)) * exp(-d * d * 3.0) * (0.12 + 0.88 * light);
}
void main() {
	vec2 seen = texelFetch(heat, ivec2(gl_FragCoord.xy), 0).rg;
	// Units of the shape, y up, from its center.
	vec2 p = (gl_FragCoord.xy / ratio - middle) / scale1;
	vec3 back = ground;
	if (sea > 0.0) {
		// Water: light from above fades with depth, and rays sway in it.
		float up = gl_FragCoord.y / float(textureSize(heat, 0).y);
		float x = p.x + (1.0 - up) * 0.55;
		float rays = pow(0.5 + 0.5 * sin(x * 5.0 + sin(time * 0.23) * 2.0 + sin(x * 2.3 - time * 0.17) * 2.0), 3.0);
		back = ground * (0.35 + 1.5 * up * up) + ground * rays * up * up * 0.9;
	}
	if (beam > 0.0) {
		// Projector: a cone of light rises from a lens under the shape.
		float rise = p.y + 1.34;
		float cone = smoothstep(0.02, -0.12, abs(p.x) - 0.1 - rise * 0.42) * step(0.0, rise);
		float dusty = 0.75 + 0.25 * sin(p.x / (0.12 + rise * 0.42) * 26.0 + time * 1.3);
		back += tint(0.8) * beam * cone * dusty * 0.2 * exp(-rise * 1.15);
		float lens = length(vec2(p.x, rise * 4.5));
		back += tint(1.0) * beam * (smoothstep(0.2, 0.02, lens) * 0.9 + 0.5 * smoothstep(0.02, 0.0, abs(lens - 0.24)) + 0.12 * exp(-lens * 3.0));
	}
	if (star > 0.0) {
		// Deep space: the band of the Milky Way with its dust lanes, and stars without number.
		vec2 q = mat2(0.82, 0.57, -0.57, 0.82) * p;
		float bend = q.y + 0.25 * (cloud(q * 0.9 + 3.0) - 0.5);
		float band = exp(-bend * bend * 2.2);
		float mist = cloud(q * vec2(1.3, 2.2) + 9.0);
		float lane = smoothstep(0.42, 0.66, cloud(q * vec2(1.7, 3.6) + 31.0)) * exp(-bend * bend * 9.0);
		vec3 hue = mix(vec3(0.20, 0.27, 0.46), vec3(0.50, 0.36, 0.31), exp(-bend * bend * 8.0));
		hue += vec3(0.30, 0.06, 0.16) * smoothstep(0.55, 0.75, cloud(q * 2.1 + 57.0));
		back += hue * band * mist * mist * (1.0 - 0.85 * lane) * 1.25 * star;
		vec2 at = gl_FragCoord.xy / ratio;
		back += (field(at / 5.0, 0.02 + 0.2 * band * mist * (1.0 - lane)) * 0.35 + field(at / 11.0 + 70.0, 0.025) * 0.8) * star;
	}
	vec3 light;
	if (star > 0.0) {
		// Stars shine: their light is added, and the brightest spot is white.
		light = back + tint(seen.r / max(seen.g, 0.004)) * seen.g + vec3(0.75) * smoothstep(0.6, 0.95, seen.g) * seen.g;
	} else light = mix(back, tint(seen.r), seen.g);
	if (glow > 0.0) {
		// Glow: smaller versions of the image serve as ready blurs. r / g is the mean heat.
		vec2 at = gl_FragCoord.xy / vec2(textureSize(heat, 0));
		float level = log2(ratio);
		vec2 haze = textureLod(heat, at, level + 1.5).rg * 0.45 + textureLod(heat, at, level + 2.5).rg * 0.35 + textureLod(heat, at, level + 3.5).rg * 0.2;
		// The difference from the background is added: light spills on black, ink spreads on paper.
		light += (tint(haze.r / max(haze.g, 0.004)) - ground) * haze.g * glow;
	}
	if (scan > 0.0) {
		// Hologram: thin horizontal lines, and a faint band of light moving slowly upward.
		float y = gl_FragCoord.y / ratio;
		float line = 0.5 + 0.5 * cos(y * 6.2832 / 4.0);
		float band = exp(-pow((fract(y / 900.0 - time * 0.07) - 0.5) * 14.0, 2.0));
		light *= 1.0 - scan * line + scan * 0.6 * band;
	}
	if (glitch > 0.0) {
		// Weak signal: coarse lines roll by, the brightness flickers, and there is snow.
		float y = gl_FragCoord.y / ratio;
		float roll = 0.5 + 0.5 * sin(y * 0.055 + time * 2.6);
		float flicker = 0.9 + 0.1 * sin(time * 47.0) * sin(time * 13.0) - 0.22 * step(0.94, hash(vec2(floor(time * 14.0), 3.0)));
		float snow = hash(floor(gl_FragCoord.xy / ratio / 1.5) + floor(time * 24.0));
		light *= mix(1.0, (0.78 + 0.3 * roll) * flicker * (0.82 + 0.36 * snow), glitch);
	}
	if (cell > 0.0) {
		// Stitch: two threads in a V; the background is the same cloth.
		vec2 at = fract(gl_FragCoord.xy / cell);
		float thread = abs(fract(at.y - abs(at.x - 0.5) * 1.2) - 0.5) * 2.0;
		float gap = smoothstep(0.0, 0.16, min(at.x, 1.0 - at.x)) * smoothstep(0.0, 0.12, abs(at.x - 0.5));
		light *= 0.5 + 0.6 * (1.0 - thread * thread) * (0.55 + 0.45 * gap);
	}
	color = vec4(light, 1.0);
}`;

/** A 256-color table (rgba) from color stops. */
export function colorTable(stops) {
	if (!(stops?.length >= 2)) throw new Error('FParticles: a palette needs at least 2 colors');
	const table = new Uint8Array(256 * 4);
	for (let i = 0; i < 256; i++) {
		const at = (i / 255) * (stops.length - 1);
		const k = Math.min(Math.floor(at), stops.length - 2);
		for (let c = 0; c < 3; c++) table[i * 4 + c] = Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * (at - k));
		table[i * 4 + 3] = 255;
	}
	return table;
}

function link(gl, vertex, fragment) {
	const program = gl.createProgram();
	for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
	return program;
}

function named(profile) {
	if (typeof profile !== 'string') return profile;
	if (!Object.hasOwn(PROFILES, profile)) throw new Error(`FParticles: there is no profile named "${profile}"`);
	return PROFILES[profile];
}

/** Look settings that the renderer keeps under their own names. */
const LOOK = ['crisp', 'glow', 'scan', 'stitch', 'trail', 'plain', 'solid', 'glitch', 'beam', 'fish', 'star', 'ground'];
const PAST = 5; // fish look this many frames back to see where they are going

export class FParticles {
	/**
	 * @param {HTMLCanvasElement} canvas
	 * @param {object} [options]
	 * @param {number} [options.count] number of particles (default: the profile's; at most 36,000 on phones)
	 * @param {number} [options.size] particle diameter in pixels (default: the profile's)
	 * Count and size are chosen once, here, and do not change later.
	 * @param {number} [options.budget] time the engine may spend per frame, ms
	 * @param {string | object} [options.profile] 'smoke', 'hologram', 'hologram2', 'ink', 'contour', 'firefly', 'kilim', 'exposure', 'shoal', 'cosmos', 'plain', or your own object
	 * @param {number[][]} [options.palette] at least 2 color stops from cold to hot (0..255 rgb)
	 * @param {[number, number]} [options.center] center of the shape, as a fraction of the canvas
	 */
	constructor(canvas, { profile = 'smoke', count, size, budget = 9, palette, center = [0.5, 0.5], seed = 1 } = {}) {
		this.canvas = canvas;
		this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
		if (!this.gl) throw new Error('FParticles: WebGL 2 is not available');
		this.small = Math.min(screen.width, screen.height) < 768;
		this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.center = center;
		this.budget = budget;
		/** Called every frame: returns the pose of the shape as { yaw, pitch, scale }.
		 * By default it sways gently; with a full turn, text would read backwards. */
		this.pose = (time) => ({ yaw: Math.sin(time * 0.4) * 0.45, pitch: 0.12, scale: 1 });
		this.stats = { fps: 0, engine: 0, active: 0 };

		const born = { ...PROFILES.smoke, ...named(profile) };
		this.size = size ?? born.size;
		this.engine = new Engine({ count: count ?? Math.min(born.count, this.small ? 36000 : Infinity), seed });
		this.shapes = new Map();
		this.solids = new Set(); // names of shapes whose far side is hidden
		this.depth = 0; // how solid the current shape is, eases in after a morph
		this.view = [0, 0];
		this.#setup();
		this.setProfile(born);
		if (palette) this.setPalette(palette);
		this.observer = new ResizeObserver(() => this.#request());
		this.observer.observe(canvas);
		// Nothing is computed while the canvas is off screen.
		this.watcher = new IntersectionObserver((seen) => {
			this.unseen = !seen.at(-1).isIntersecting;
			this.before = undefined;
			this.#request();
		});
		this.watcher.observe(canvas);
		canvas.addEventListener('webglcontextlost', this.#lost);
		canvas.addEventListener('webglcontextrestored', this.#restored);
		this.#request();
	}

	/** Add a shape: points [x, y, z, ...] or { points, spin, heat, solid }, or a function
	 * (random, count) => ... that returns them. */
	add(name, shape) {
		const made = typeof shape === 'function' ? shape(this.engine.random, this.engine.count) : shape;
		const ready = this.engine.prepare(made.points ?? made, made.spin, made.heat);
		if (this.shapes.has(name)) this.engine.release(this.shapes.get(name));
		this.shapes.set(name, ready);
		if (made.solid) this.solids.add(name);
		else this.solids.delete(name);
		return this;
	}

	/** Morph to a shape. */
	morph(name) {
		const shape = this.shapes.get(name);
		if (!shape) throw new Error(`FParticles: there is no shape named "${name}"`);
		this.engine.morph(shape);
		this.changed = this.engine.time;
		this.whole = this.solids.has(name);
		this.#request();
		return this;
	}

	/** Scatter: let go of the shape and turn to dust. */
	scatter() {
		this.engine.scatter();
		this.whole = false;
		this.#request();
		return this;
	}

	/** false: hot particles are clever (default). true: cold particles are clever. */
	setInverse(inverse) {
		this.engine.inverse = inverse;
		this.#request();
		return this;
	}

	/**
	 * Profile: the name of a built-in one (see profiles.js) or a profile object.
	 * The object may hold only the settings to change: setProfile({ density: 0.7 }).
	 * The number and size of particles do not change; they are chosen at creation.
	 */
	setProfile(profile) {
		// A profile chosen by name is applied in full: nothing is left from the previous one.
		const whole = typeof profile === 'string' ? { ...PROFILES.smoke, ...named(profile) } : profile;
		const { count, size, palette, ...rest } = whole;
		const tuning = {};
		const look = {};
		for (const [name, value] of Object.entries(rest)) {
			if (!LOOK.includes(name)) tuning[name] = value;
			else if (value !== undefined) look[name] = value;
		}
		this.engine.setTuning(tuning); // throws on an unknown name, before anything has changed
		Object.assign(this, look);
		if (palette) this.setPalette(palette);
		this.#request();
		return this;
	}

	/** Settings of heat and wit: see core/include/fparticles.h, fp_tuning. */
	setTuning(tuning) {
		this.engine.setTuning(tuning);
		this.#request();
		return this;
	}

	/** Color scale: at least 2 evenly spaced rgb stops (0..255), from cold to hot. */
	setPalette(stops) {
		const { gl } = this;
		const table = colorTable(stops);
		this.stops = stops;
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.table);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, table);
		gl.activeTexture(gl.TEXTURE0);
		this.#request();
		return this;
	}

	destroy() {
		this.#stop();
		this.observer.disconnect();
		this.watcher.disconnect();
		this.canvas.removeEventListener('webglcontextlost', this.#lost);
		this.canvas.removeEventListener('webglcontextrestored', this.#restored);
		const { gl } = this;
		for (const buffer of this.grains) gl.deleteBuffer(buffer);
		gl.deleteTexture(this.front);
		gl.deleteFramebuffer(this.mask);
		gl.deleteVertexArray(this.cloud);
		gl.deleteVertexArray(this.blank);
		gl.deleteTexture(this.image);
		gl.deleteTexture(this.table);
		gl.deleteFramebuffer(this.sensor);
		gl.deleteProgram(this.program);
		gl.deleteProgram(this.colorize);
		gl.deleteProgram(this.fade);
	}

	/** Drawing stops; no new frame is requested until restored, or ever after destroy. */
	#stop() {
		cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.stopped = true;
	}

	/** The browser took the GPU away (happens on phones when sent to the background). */
	#lost = (event) => {
		event.preventDefault(); // we want it back
		this.#stop();
	};

	/** The GPU is back: everything on it is rebuilt, and the particles continue where they were. */
	#restored = () => {
		this.stopped = false;
		this.before = undefined;
		this.#setup();
		this.setPalette(this.stops);
		this.width = 0;
		this.#request();
	};

	#setup() {
		const { gl, engine } = this;
		this.fade = link(gl, SCREEN, FADE);
		this.colorize = link(gl, SCREEN, COLORIZE);
		gl.useProgram(this.colorize);
		gl.uniform1i(gl.getUniformLocation(this.colorize, 'heat'), 0);
		gl.uniform1i(gl.getUniformLocation(this.colorize, 'scale'), 1);
		this.look = Object.fromEntries(['glow', 'scan', 'time', 'ratio', 'ground', 'cell', 'glitch', 'beam', 'star', 'sea', 'scale1', 'middle'].map((name) => [name, gl.getUniformLocation(this.colorize, name)]));
		this.blank = gl.createVertexArray();
		// Sensor: a screen-sized, 8-bit (0..255) image of heat, next to the brightness of the particle.
		const texture = () => {
			const made = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, made);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			return made;
		};
		this.table = texture();
		this.image = texture();
		this.sensor = gl.createFramebuffer();
		this.front = texture();
		this.mask = gl.createFramebuffer();

		this.program = link(gl, VERTEX, FRAGMENT);
		gl.useProgram(this.program);
		const names = ['size', 'view', 'center', 'scale', 'point', 'crisp', 'pixels', 'cell', 'square', 'plain', 'solid', 'masking', 'fish', 'time', 'glitch', 'star'];
		this.at = Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(this.program, name)]));
		gl.uniform1i(gl.getUniformLocation(this.program, 'front'), 2);
		this.cloud = gl.createVertexArray();
		gl.bindVertexArray(this.cloud);
		this.grains = [];
		this.turn = 0;
		gl.enableVertexAttribArray(0);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.clearColor(0, 0, 0, 1);
	}

	/** Rebuilds if the size of the canvas or the pixel ratio of the screen has changed. Called
	 * right before drawing: resizing clears a canvas, and no empty frame should slip in. */
	/** Sends the particles to the GPU. Fish also need where they were, so a few frames are kept. */
	#upload() {
		const { gl, engine, grains } = this;
		const wanted = this.fish > 0 ? PAST : 1;
		const fresh = grains.length !== wanted;
		if (fresh) {
			for (const buffer of grains.splice(0)) gl.deleteBuffer(buffer);
			for (let k = 0; k < wanted; k++) {
				grains.push(gl.createBuffer());
				gl.bindBuffer(gl.ARRAY_BUFFER, grains[k]);
				gl.bufferData(gl.ARRAY_BUFFER, engine.out, gl.DYNAMIC_DRAW);
			}
			this.turn = 0;
		}
		// While paused nothing moves; keeping the old frames keeps the directions.
		if (engine.time !== this.sent) this.turn = (this.turn + 1) % wanted;
		this.sent = engine.time;
		gl.bindBuffer(gl.ARRAY_BUFFER, grains[this.turn]);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, engine.out, 0, engine.active * 4);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		if (wanted > 1) {
			gl.bindBuffer(gl.ARRAY_BUFFER, grains[(this.turn + 1) % wanted]);
			gl.enableVertexAttribArray(1);
			gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
		} else gl.disableVertexAttribArray(1);
	}

	/** Depth of the nearest surface, in a small image: what lies behind it will be hidden. */
	#cover() {
		const { gl, at } = this;
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.mask);
		gl.viewport(0, 0, this.coverWidth, this.coverHeight);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, null); // it cannot be read while it is written
		gl.enable(gl.DEPTH_TEST);
		gl.clear(gl.DEPTH_BUFFER_BIT);
		gl.uniform1i(at.masking, 1);
		// Few particles stand farther apart, so each has to cover more.
		gl.uniform1f(at.point, Math.max(1.5, ((this.scale / 300) * 2.1 * Math.sqrt(96000 / this.engine.active)) * (this.coverWidth / this.width) * 2));
		gl.drawArrays(gl.POINTS, 0, this.engine.active);
		gl.uniform1i(at.masking, 0);
		gl.disable(gl.DEPTH_TEST);
		gl.bindTexture(gl.TEXTURE_2D, this.front);
		gl.activeTexture(gl.TEXTURE0);
	}

	#resize() {
		const { canvas } = this;
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		const ratio = Math.min(devicePixelRatio, 2);
		if (!width || !height || (width === this.width && height === this.height && ratio === this.ratio)) return;
		this.width = width;
		this.height = height;
		this.ratio = ratio;
		canvas.width = Math.round(width * this.ratio);
		canvas.height = Math.round(height * this.ratio);
		const { gl } = this;
		gl.bindTexture(gl.TEXTURE_2D, this.image);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, canvas.width, canvas.height, 0, gl.RG, gl.UNSIGNED_BYTE, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.sensor);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.image, 0);
		this.coverWidth = Math.ceil(width / 2);
		this.coverHeight = Math.ceil(height / 2);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, this.front);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.coverWidth, this.coverHeight, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.mask);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.front, 0);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		const wide = width >= 600 && width > height;
		this.scale = wide ? Math.min(width * 0.25, height * 0.38) : Math.min(width * 0.44, height * 0.21);
		this.engine.setBounds(width / 2 / this.scale, height / 2 / this.scale);
	}

	#request() {
		if (this.stopped || this.unseen) return;
		this.frame ||= requestAnimationFrame((ms) => this.#draw(ms));
	}

	#draw(ms) {
		this.frame = 0;
		this.#resize();
		if (!this.width) return; // the canvas has no size; the observer will tell when it does
		const { engine, gl, at, view, stats } = this;
		const dt = Math.min((ms - (this.before ?? ms)) / 1000, 1);
		this.before = ms;
		const pose = this.pose(this.still ? 0 : engine.time);
		engine.setTransform(pose.yaw ?? 0, pose.pitch ?? 0, pose.scale ?? 1);

		if (this.still) {
			engine.settle();
		} else {
			this.#request();
			const begun = performance.now();
			engine.step(dt);
			this.#govern(performance.now() - begun, dt);
			// The view sways slightly by itself; that is how depth is felt.
			// Not when weaving: particles crossing a stitch border would make the cloth flicker.
			const sway = this.stitch > 0 ? 0 : 1;
			view[0] = Math.sin(engine.time * 0.4) * sway;
			view[1] = Math.cos(engine.time * 0.31) * 0.7 * sway;
		}
		stats.active = engine.active;

		this.#upload();
		gl.uniform2f(at.size, this.width, this.height);
		gl.uniform2f(at.view, view[0], view[1]);
		gl.uniform2f(at.center, this.width * this.center[0], this.height * this.center[1]);
		gl.uniform1f(at.scale, this.scale);
		gl.uniform1f(at.time, engine.time % 1000);
		gl.uniform1f(at.fish, this.fish);
		gl.uniform1f(at.star, this.star);
		// A shape becomes solid once its particles have mostly arrived.
		const settled = this.still ? 1 : Math.min(Math.max((engine.time - (this.changed ?? 0) - 0.9) / 1.4, 0), 1);
		const aim = this.whole ? this.solid * settled : 0;
		this.depth = this.still || dt === 0 ? aim : this.depth + (aim - this.depth) * (1 - Math.exp(-dt * 6));
		const solid = this.plain || this.depth < 0.01 ? 0 : this.depth;
		gl.uniform1f(at.solid, 0);
		gl.uniform1f(at.glitch, 0);
		gl.uniform1f(at.cell, 0);
		if (solid > 0) this.#cover();
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_2D, this.front);
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1f(at.solid, solid);
		gl.uniform1f(at.glitch, this.still ? 0 : this.glitch);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.sensor);
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		if (this.trail > 0 && !this.still) {
			// Exposure: the old image fades over trail seconds; its heat drops too, so its color shifts.
			const keep = Math.exp(-dt / this.trail);
			gl.useProgram(this.fade);
			gl.bindVertexArray(this.blank);
			gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
			gl.blendColor(keep, keep, keep, keep);
			gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.blendFunc(gl.ONE, gl.ONE);
			gl.useProgram(this.program);
			gl.bindVertexArray(this.cloud);
		} else {
			gl.clear(gl.COLOR_BUFFER_BIT);
		}
		// Of overlapping particles the hottest shows; if added up, crowded places would look hot.
		gl.blendEquation(gl.MAX);
		// Fine particles stay the same on every screen; large ones scale with the shape.
		const fine = Math.min(this.size, 1.25);
		gl.uniform1f(at.point, (fine + ((this.size - fine) * this.scale) / 300) * this.ratio);
		gl.uniform1f(at.crisp, this.crisp);
		// A stitch fits screen pixels exactly, or a moire pattern would appear in the cloth.
		const cell = this.stitch > 0 ? Math.max(3, Math.round(((this.stitch * this.scale) / 300) * this.ratio)) : 0;
		gl.uniform1f(at.cell, cell);
		gl.uniform1i(at.square, cell > 0 || this.plain ? 1 : 0);
		gl.uniform1i(at.plain, this.plain ? 1 : 0);
		gl.uniform2f(at.pixels, this.canvas.width, this.canvas.height);
		gl.drawArrays(gl.POINTS, 0, engine.active);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.disable(gl.BLEND);
		const blurred = this.glow > 0;
		// The filter needs the smaller sizes; without glow, preparing them would be a waste.
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, blurred ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
		if (blurred) gl.generateMipmap(gl.TEXTURE_2D);
		gl.useProgram(this.colorize);
		gl.uniform1f(this.look.glow, this.glow);
		gl.uniform1f(this.look.scan, this.scan);
		gl.uniform3f(this.look.ground, this.ground[0] / 255, this.ground[1] / 255, this.ground[2] / 255);
		gl.uniform1f(this.look.time, engine.time % 1000);
		gl.uniform1f(this.look.ratio, this.ratio);
		gl.uniform1f(this.look.cell, cell);
		gl.uniform1f(this.look.glitch, this.still ? 0 : this.glitch);
		gl.uniform1f(this.look.beam, this.beam);
		gl.uniform1f(this.look.star, this.star);
		gl.uniform1f(this.look.sea, this.fish);
		gl.uniform1f(this.look.scale1, this.scale);
		gl.uniform2f(this.look.middle, this.width * this.center[0], this.height * (1 - this.center[1]));
		gl.bindVertexArray(this.blank);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.useProgram(this.program);
		gl.bindVertexArray(this.cloud);
		gl.enable(gl.BLEND);
	}

	/** Time budget: if the engine is slow, frames are not dropped; there are fewer particles. */
	#govern(cost, dt) {
		const { engine, stats } = this;
		stats.engine += (cost - stats.engine) * 0.05;
		if (dt > 0) stats.fps += (1 / dt - stats.fps) * 0.05;
		this.ticks = (this.ticks ?? 0) + 1;
		if (this.ticks < 90 || this.ticks % 20) return; // warm-up, then occasional adjustment
		const least = Math.min(engine.count, 8000);
		if (stats.engine > this.budget) {
			engine.active = Math.max(least, Math.floor(engine.active * 0.93));
		} else if (stats.engine < this.budget * 0.75 && engine.active < engine.count) {
			engine.active = Math.min(engine.count, Math.ceil(engine.active * 1.03));
		}
	}
}
