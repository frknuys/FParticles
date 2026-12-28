/**
 * Realistic objects, modeled in code. Each is a real surface with light baked in: every
 * point knows how bright it is, and that becomes the heat of its particle.
 *
 * Models are written y UP, facing +z; the result is flipped to the library's y down.
 */
const TAU = Math.PI * 2;
const { abs, min, max, sqrt, hypot, sin, cos, exp, atan2, floor } = Math;
const clamp = (v, low = 0, high = 1) => (v < low ? low : v > high ? high : v);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
	const t = clamp((v - a) / (b - a));
	return t * t * (3 - 2 * t);
};

/* ---- Distance functions: negative inside, positive outside ---- */

/** Union with a soft seam of width k. */
const join = (a, b, k) => {
	const h = max(k - abs(a - b), 0) / k;
	return min(a, b) - h * h * k * 0.25;
};
/** a with b carved out, the rim rounded by k. */
const carve = (a, b, k) => -join(-a, b, k);
const ball = (x, y, z, r) => sqrt(x * x + y * y + z * z) - r;
const egg = (x, y, z, a, b, c) => {
	const k = sqrt((x / a) ** 2 + (y / b) ** 2 + (z / c) ** 2);
	const g = sqrt((x / (a * a)) ** 2 + (y / (b * b)) ** 2 + (z / (c * c)) ** 2);
	return g > 0 ? (k * (k - 1)) / g : -min(a, b, c);
};
/** A rod from a to b whose radius goes from r to s. */
const rod = (x, y, z, ax, ay, az, bx, by, bz, r, s = r) => {
	const [dx, dy, dz, px, py, pz] = [bx - ax, by - ay, bz - az, x - ax, y - ay, z - az];
	const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz));
	return sqrt((px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2) - (r + (s - r) * t);
};
const box = (x, y, z, a, b, c, round) => {
	const [p, q, w] = [abs(x) - a + round, abs(y) - b + round, abs(z) - c + round];
	return sqrt(max(p, 0) ** 2 + max(q, 0) ** 2 + max(w, 0) ** 2) + min(max(p, q, w), 0) - round;
};

/* ---- From model to points ---- */

/** Seeded, so that an object is the same everywhere (mulberry32). */
function dice(seed) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const LIGHT = [0.36, 0.78, 0.51];
/** Light on a surface: sky from above, a lamp from the upper right, a little shine. */
function lit(nx, ny, nz, shine) {
	const lamp = max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
	return 0.2 + 0.14 * (0.5 + 0.5 * ny) + 0.62 * lamp + shine * lamp ** 24;
}

/** Points on a surface: position, normal, heat; spread is their typical spacing. */
class Skin {
	at = [];
	spread = [];

	put(x, y, z, nx, ny, nz, heat, spread, weight = 1) {
		this.at.push(x, y, z, nx, ny, nz, clamp(heat, 0.02, 1), weight);
		this.spread.push(spread);
	}

	/** The surface of a distance function inside a box. tone(x, y, z) => [albedo, shine]. */
	solid(f, [x0, y0, z0, x1, y1, z1], amount, tone, seed = 1) {
		const random = dice(seed);
		// Narrow down to the small cubes that the surface passes through.
		let size = max(x1 - x0, y1 - y0, z1 - z0) / 16;
		let cubes = [];
		for (let x = x0 + size / 2; x < x1 + size / 2; x += size) {
			for (let y = y0 + size / 2; y < y1 + size / 2; y += size) {
				for (let z = z0 + size / 2; z < z1 + size / 2; z += size) if (abs(f(x, y, z)) < size * 1.3) cubes.push(x, y, z);
			}
		}
		for (let level = 0; level < 2; level++) {
			const next = [];
			size /= 2;
			for (let i = 0; i < cubes.length; i += 3) {
				for (let k = 0; k < 8; k++) {
					const x = cubes[i] + (k & 1 ? 0.5 : -0.5) * size;
					const y = cubes[i + 1] + (k & 2 ? 0.5 : -0.5) * size;
					const z = cubes[i + 2] + (k & 4 ? 0.5 : -0.5) * size;
					if (abs(f(x, y, z)) < size * (level ? 0.75 : 1)) next.push(x, y, z);
				}
			}
			cubes = next;
		}
		const total = cubes.length / 3;
		const spread = size * sqrt(total / amount) * 0.62;
		const e = 0.003;
		for (let n = 0; n < amount; n++) {
			const i = floor(((n + random()) / amount) * total) * 3;
			let x = cubes[i] + (random() - 0.5) * size;
			let y = cubes[i + 1] + (random() - 0.5) * size;
			let z = cubes[i + 2] + (random() - 0.5) * size;
			let nx = 0;
			let ny = 0;
			let nz = 0;
			let d = 0;
			for (let step = 0; step < 3; step++) {
				d = f(x, y, z);
				if (step === 2) break;
				nx = f(x + e, y, z) - d;
				ny = f(x, y + e, z) - d;
				nz = f(x, y, z + e) - d;
				const slope = hypot(nx, ny, nz) || 1;
				const move = (d * e) / slope;
				[nx, ny, nz] = [nx / slope, ny / slope, nz / slope];
				[x, y, z] = [x - nx * move, y - ny * move, z - nz * move];
			}
			if (abs(d) > 0.01) continue;
			// Corners and hollows get less light: how soon does the way out meet the surface?
			let shade = 0;
			for (const [far, share] of [[0.03, 9], [0.08, 4], [0.18, 1.7], [0.34, 0.6]]) shade += max(0, far - f(x + nx * far, y + ny * far, z + nz * far)) * share;
			const [albedo, shine] = tone(x, y, z, nx, ny, nz);
			this.put(x, y, z, nx, ny, nz, lit(nx, ny, nz, shine) * albedo * exp(-shade * 1.5), spread, (total * size * size) / amount);
		}
		return this;
	}

	/** A sheet (u, v) => [x, y, z], both 0..1. tone(u, v) => [albedo, shine, weight]; seen from both sides. */
	sheet(f, amount, spread, tone, seed = 1) {
		const random = dice(seed);
		const e = 0.002;
		const rows = max(1, Math.round(sqrt(amount)));
		for (let n = 0; n < amount; n++) {
			const u = ((n % rows) + random()) / rows;
			const v = (floor(n / rows) + random()) / Math.ceil(amount / rows);
			const p = f(u, v);
			const a = f(u < 0.5 ? u + e : u - e, v);
			const b = f(u, v < 0.5 ? v + e : v - e);
			const [ax, ay, az, bx, by, bz] = [a[0] - p[0], a[1] - p[1], a[2] - p[2], b[0] - p[0], b[1] - p[1], b[2] - p[2]];
			let [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
			const size = hypot(nx, ny, nz) || 1;
			const side = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2] < 0 ? -1 : 1;
			[nx, ny, nz] = [(nx / size) * side, (ny / size) * side, (nz / size) * side];
			const [albedo, shine, weight = 1] = tone(u, v, p, nx, ny, nz);
			// Equal steps in u and v are not equal areas: large pieces get more particles.
			this.put(p[0], p[1], p[2], nx, ny, nz, lit(nx, ny, nz, shine) * albedo, spread, (weight * size) / (e * e * amount));
		}
		return this;
	}

	/** Turns and scales everything put so far. */
	place(move) {
		const { at } = this;
		for (let i = 0; i < at.length; i += 8) {
			[at[i], at[i + 1], at[i + 2]] = move(at[i], at[i + 1], at[i + 2]);
			const [ox, oy, oz] = move(0, 0, 0);
			const [x, y, z] = move(at[i + 3], at[i + 4], at[i + 5]);
			const size = hypot(x - ox, y - oy, z - oz) || 1;
			[at[i + 3], at[i + 4], at[i + 5]] = [(x - ox) / size, (y - oy) / size, (z - oz) / size];
		}
		return this;
	}
}

/** A shape maker from a model. The model is built once, on first use. */
const object = (model) => {
	let skin;
	return (random, count) => {
		skin ??= model();
		const { at, spread } = skin;
		const points = new Float32Array(count * 3);
		const heat = new Float32Array(count);
		let total = 0;
		for (let k = 7; k < at.length; k += 8) total += at[k];
		let i = 0;
		let owed = random();
		for (let k = 0; k < spread.length && i < count; k++) {
			const o = k * 8;
			owed += (at[o + 7] / total) * count;
			for (; owed >= 1 && i < count; owed--, i++) {
				// Particles sharing a point spread out along the surface, not off it.
				const [nx, ny, nz] = [at[o + 3], at[o + 4], at[o + 5]];
				const [a, b, c] = [random() - 0.5, random() - 0.5, random() - 0.5];
				const off = a * nx + b * ny + c * nz;
				const s = spread[k] * 1.6;
				points[i * 3] = at[o] + (a - off * nx) * s;
				points[i * 3 + 1] = -(at[o + 1] + (b - off * ny) * s);
				points[i * 3 + 2] = at[o + 2] + (c - off * nz) * s;
				heat[i] = at[o + 6] ** 0.7; // lifts the shadows
			}
		}
		for (; i < count; i++) {
			const o = floor(random() * spread.length) * 8;
			points.set([at[o], -at[o + 1], at[o + 2]], i * 3);
			heat[i] = at[o + 6] ** 0.7;
		}
		return { points, heat, solid: true };
	};
};

/* ---- Objects ---- */

/** Human skull: brow, eye sockets, cheekbones, teeth and jaw. */
export const skull = object(() => {
	const teeth = [];
	for (let k = 0; k < 8; k++) {
		const a = (k + 0.5) * 0.19;
		teeth.push([sin(a) * 0.235, 0.3 + cos(a) * 0.3, k < 1 ? 0.031 : k < 3 ? 0.026 : 0.033]);
	}
	const f = (px, y, z) => {
		const x = abs(px);
		// Braincase, forehead, the hollow of the temples, the base.
		let d = egg(x, y - 0.38, z + 0.14, 0.6, 0.55, 0.75);
		d = join(d, egg(x, y - 0.32, z - 0.2, 0.47, 0.42, 0.41), 0.25);
		d = carve(d, egg(x - 0.7, y - 0.14, z - 0.36, 0.19, 0.27, 0.27), 0.2);
		d = join(d, egg(x, y + 0.1, z + 0.16, 0.4, 0.28, 0.44), 0.15);
		// Face: middle, brow, outer rim of the eye, cheekbone and its arch.
		d = join(d, egg(x, y + 0.13, z - 0.3, 0.36, 0.3, 0.27), 0.12);
		d = join(d, rod(x, y, z, 0.06, 0.12, 0.6, 0.36, 0.16, 0.5, 0.05, 0.055), 0.14);
		d = join(d, rod(x, y, z, 0.41, 0.12, 0.43, 0.42, -0.12, 0.4, 0.045, 0.055), 0.1);
		d = join(d, rod(x, y, z, 0.2, -0.27, 0.5, 0.41, -0.2, 0.39, 0.07, 0.085), 0.12);
		d = join(d, rod(x, y, z, 0.43, -0.19, 0.37, 0.57, -0.14, 0.05, 0.055, 0.03), 0.07);
		d = join(d, rod(x, y, z, 0.57, -0.14, 0.05, 0.44, -0.06, -0.2, 0.03, 0.06), 0.09);
		d = join(d, egg(x, y + 0.43, z - 0.36, 0.23, 0.2, 0.255), 0.12);
		d = join(d, rod(x, y, z, 0, 0.08, 0.58, 0, -0.1, 0.69, 0.05, 0.035), 0.07);
		// Openings: eyes slanting outward, and the pear-shaped nose.
		const ex = x - 0.225;
		const ey = y + 0.03 + ex * 0.25;
		d = carve(d, join(egg(ex, ey, z - 0.56, 0.158, 0.145, 0.27), egg(ex + 0.03, ey, z - 0.35, 0.1, 0.1, 0.2), 0.08), 0.05);
		d = carve(d, join(egg(x - 0.05, y + 0.29, z - 0.62, 0.062, 0.075, 0.2), egg(x, y + 0.2, z - 0.64, 0.055, 0.1, 0.2), 0.05), 0.02);
		if (y < -0.1 && z > 0.3) d = min(d, box(x, y + 0.25, z - 0.52, 0.007, 0.1, 0.09, 0.005));
		// Lower jaw: chin, body, and the flat branch up to the ear.
		let jaw = rod(x, y, z, 0, -0.93, 0.5, 0.12, -0.925, 0.48, 0.08, 0.08);
		jaw = join(jaw, rod(x, y, z, 0.12, -0.9, 0.48, 0.4, -0.74, 0.08, 0.085, 0.075), 0.1);
		jaw = join(jaw, rod(x, y, z, 0.12, -0.8, 0.47, 0.38, -0.66, 0.1, 0.06, 0.06), 0.1);
		const [bx, by, bz] = [x - 0.445 - (y + 0.5) * 0.12, y + 0.47, z - 0.03 + (y + 0.5) * 0.18];
		jaw = join(jaw, box(bx, by, bz, 0.035, 0.27, 0.125, 0.035), 0.09);
		jaw = carve(jaw, egg(bx, y + 0.19, bz - 0.02, 0.2, 0.08, 0.06), 0.04);
		d = min(d, jaw);
		if (y < -0.48 && y > -0.9 && z > 0.12) {
			for (const [tx, tz, r] of teeth) {
				d = join(d, rod(x, y, z, tx, -0.52, tz, tx * 1.01, -0.64, tz + 0.012, r * 0.85, r), 0.01);
				d = join(d, rod(x, y, z, tx * 0.96, -0.71, tz - 0.012, tx * 0.94, -0.82, tz - 0.012, r * 0.92, r * 0.8), 0.01);
			}
		}
		return d;
	};
	return new Skin().solid(f, [-0.7, -1.06, -0.95, 0.7, 0.98, 0.8], 26000, (x, y, z) => {
		const tooth = y < -0.53 && y > -0.81 && z > 0.3 && x * x + (z - 0.3) ** 2 > 0.05 ? 1.3 : 1;
		// Fine seams where the plates of the skull have grown together.
		const seam = y > 0.3 && (abs(z - 0.12 - 0.012 * sin(x * 60)) < 0.009 || (z < 0.12 && abs(x - 0.01 * sin(z * 70)) < 0.008)) ? 0.55 : 1;
		return [1.12 * tooth * seam, 0.25];
	}).place((x, y, z) => [x * 0.98, y * 0.98 + 0.03, z * 0.98 + 0.05]);
});

/** A rose in bloom: spiraling petals, sepals, a thorny stem and leaves. */
export const rose = object(() => {
	const skin = new Skin();
	// One long ribbon winds into every petal; it opens as it goes outward.
	const bloom = (u, v) => {
		const t = mix(-TAU * 0.3, 15 * Math.PI, v ** 0.8);
		const open = (Math.PI / 2) * exp(-t / (8 * Math.PI));
		const turn = (((3.6 * t) % TAU) + TAU) % TAU;
		const edge = 1 - (1 - turn / Math.PI) ** 4 / 2 + sin(15 * t) / 150;
		const curl = 2 * (u * u - u) ** 2 * sin(open);
		const r = edge * (u * sin(open) + curl * cos(open));
		const h = edge * (u * cos(open) - curl * sin(open));
		return [r * cos(t) * 0.7, h * 0.72, r * sin(t) * 0.7];
	};
	skin.sheet(bloom, 30000, 0.012, (u, v, p) => {
		const deep = smooth(0.15, 0.95, u);
		const rim = smooth(0.93, 0.995, u) * 0.3;
		return [0.25 + 0.95 * deep * (0.75 + 0.25 * v) + rim, 0.15, 0.4 + 0.8 * u];
	}, 3);
	skin.place((x, y, z) => {
		// The bloom leans toward the viewer.
		const [c, s] = [cos(0.62), sin(0.62)];
		return [x, y * c - z * s + 0.3, y * s + z * c + 0.06];
	});
	const stem = (y) => [0.05 * sin(y * 2.4) - 0.02, y, 0.05 * cos(y * 1.7) - 0.02];
	const f = (x, y, z) => {
		const [cx, , cz] = stem(y);
		let d = max(hypot(x - cx, z - cz) - 0.026, y - 0.28, -1.12 - y) * 0.9;
		d = join(d, egg(x, y - 0.27, z + 0.01, 0.085, 0.09, 0.085), 0.06);
		for (const [ty, a] of [[-0.1, 0.4], [-0.36, 2.6], [-0.62, 4.9], [-0.86, 1.4]]) {
			const [tx, , tz] = stem(ty);
			d = join(d, rod(x, y, z, tx, ty, tz, tx + cos(a) * 0.075, ty + 0.03, tz + sin(a) * 0.075, 0.016, 0.002), 0.012);
		}
		return d;
	};
	skin.solid(f, [-0.2, -1.12, -0.2, 0.2, 0.38, 0.2], 3200, () => [0.62, 0.1], 5);
	const leaf = (y0, a, long, droop) => (u, v) => {
		const [bx, , bz] = stem(y0);
		const w = (v - 0.5) * 2;
		const saw = 1 + 0.05 * sin(u * 80);
		const wide = 0.19 * long * 2 * sin(Math.PI * u ** 0.8) ** 0.9 * (1 - 0.25 * u) * saw;
		const along = 0.07 + u * long;
		const lift = u * 0.16 - droop * u * u + abs(w) * wide * 0.35;
		return [bx + cos(a) * along - sin(a) * w * wide, y0 + lift, bz + sin(a) * along + cos(a) * w * wide];
	};
	for (const [y0, a, long, droop] of [[-0.28, 0.35, 0.5, 0.2], [-0.5, 2.75, 0.55, 0.26], [-0.72, 0.9, 0.36, 0.1]]) {
		skin.sheet(leaf(y0, a, long, droop), 3600, 0.01, (u, v) => {
			const w = abs(v - 0.5) * 2;
			const vein = w < 0.05 || abs(((u * 9 - w * 1.6) % 1) - 0.5) < 0.07 ? 1.35 : 0.85;
			return [0.62 * vein, 0.15];
		}, 7);
		const [bx, , bz] = stem(y0);
		skin.solid((x, y, z) => rod(x, y, z, bx, y0, bz, bx + cos(a) * 0.09, y0 + 0.02, bz + sin(a) * 0.09, 0.011), [bx - 0.13, y0 - 0.05, bz - 0.13, bx + 0.13, y0 + 0.08, bz + 0.13], 200, () => [0.6, 0.1]);
	}
	for (let k = 0; k < 5; k++) {
		const a = (k / 5) * TAU + 0.3;
		skin.sheet((u, v) => {
			const w = (v - 0.5) * 0.13 * (1 - u) ** 0.7;
			const r = 0.07 + 0.2 * u;
			return [cos(a) * r - sin(a) * w, 0.27 - 0.16 * u * u + 0.03 * u, cos(1.57 - a) * r + cos(a) * w];
		}, 500, 0.01, () => [0.6, 0.1], 9 + k);
	}
	return skin.place((x, y, z) => [x * 0.98, y * 0.98 + 0.06, z * 0.98]);
});

/** A nautilus shell cut in half: the spiral, its chambers and the thin walls between. */
export const nautilus = object(() => {
	const skin = new Skin();
	const GROW = 0.176;
	const TURNS = 2.75 * TAU;
	const reach = (a) => 1.02 * exp(-GROW * (TURNS - a));
	const START = 0.2 * TAU;
	// Center and radius of the tube at angle a. Its inner side rests on the previous turn.
	const tube = (a) => {
		const outer = reach(a);
		const inner = reach(a - TAU) * 0.985;
		return [(outer + inner) / 2, (outer - inner) / 2];
	};
	const angle = (u) => {
		const low = exp(GROW * START * 2);
		return Math.log(mix(low, exp(GROW * TURNS * 2), u)) / (GROW * 2);
	};
	const point = (a, r, z) => [cos(-a + 0.5) * r, sin(-a + 0.5) * r, z];
	// The wall, half of it: the other half is cut away toward the viewer.
	skin.sheet((u, v) => {
		const a = angle(u);
		const [middle, half] = tube(a);
		const b = v * Math.PI;
		return point(a, middle + cos(b) * half, -sin(b) * half * 1.25);
	}, 22000, 0.012, (u, v, p) => {
		const a = angle(u);
		// Seen from outside there are flame-like stripes, seen from inside mother-of-pearl.
		const stripe = 0.8 + 0.2 * sin(a * 9 + sin(v * 9) * 1.4);
		return [0.32 + 0.6 * stripe * (0.5 + 0.5 * abs(cos(v * Math.PI))), 0.5];
	}, 2);
	// The cut edge shines: outer and inner outline.
	for (const [from, thick, bright] of [[0, 0.012, 1.7]]) {
		skin.sheet((u, v) => {
			const a = angle(u);
			return point(a, reach(a) - (from + v) * thick * (0.4 + reach(a)), 0.004);
		}, 9000, 0.005, () => [bright, 0, 1.5], 4);
	}
	// Chamber walls: curved, ever wider apart. The last part is the open living room.
	for (let a = START + 0.4; a < TURNS - 1.9; a += 0.235) {
		const [middle, half] = tube(a);
		const wall = (s, z) => {
			const bow = 0.62 * half * (1 - s * s) * 0.9;
			return point(a - bow / (middle + s * half), middle + s * half, z);
		};
		const share = half / 0.3;
		skin.sheet((u, v) => {
			const b = u * Math.PI;
			const r = sqrt(v);
			return wall(cos(b) * r, -sin(b) * r * half * 1.2);
		}, floor(40 + 500 * share), 0.01, (u, v) => [0.5 + 0.25 * v, 0.3], 11);
		skin.sheet((u, v) => {
			const p = wall(u * 2 - 1, 0.004);
			return [p[0], p[1] + v * 0.006, p[2]];
		}, floor(30 + 260 * share), 0.004, () => [1.6, 0, 3], 12);
	}
	return skin.place((x, y, z) => [x * 0.98 - 0.1, y * 0.98 + 0.08, z + 0.16]);
});

/** An astronaut drifting in space: helmet, visor, life support, a creased suit. */
export const astronaut = object(() => {
	// Joints of the pose: one arm raised, legs floating.
	const [HR, ER, WR] = [[0.27, 0.36, 0], [0.56, 0.42, 0.14], [0.66, 0.74, 0.24]];
	const [HL, EL, WL] = [[-0.27, 0.36, 0], [-0.52, 0.12, 0.1], [-0.42, -0.12, 0.34]];
	const [TR, KR, AR] = [[0.13, -0.2, 0], [0.24, -0.58, 0.18], [0.24, -0.92, -0.06]];
	const [TL, KL, AL] = [[-0.13, -0.2, 0], [-0.2, -0.56, 0.28], [-0.24, -0.88, 0.14]];
	const limb = (x, y, z, a, b, r, s) => {
		const d = rod(x, y, z, ...a, ...b, r, s);
		if (d > 0.05) return d;
		const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const t = ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / hypot(dx, dy, dz);
		// Creases across the limb, uneven like real cloth.
		return d + 0.007 * sin(t * 62 + 2.2 * sin(x * 17 + z * 13)) * (0.6 + 0.4 * sin(t * 19));
	};
	const HEAD = [0, 0.7, 0.05];
	const visor = (x, y, z) => egg(x, y - 0.7, z - 0.13, 0.185, 0.16, 0.185);
	const f = (x, y, z) => {
		// Torso and hips.
		let d = join(egg(x, y - 0.22, z, 0.275, 0.32, 0.2), egg(x, y + 0.13, z, 0.225, 0.18, 0.18), 0.12);
		if (d < 0.05) d += 0.006 * sin(y * 55 + 2 * sin(x * 14)) * smooth(0.12, -0.12, y);
		d = join(d, limb(x, y, z, HR, ER, 0.125, 0.105), 0.07);
		d = join(d, limb(x, y, z, HL, EL, 0.125, 0.105), 0.07);
		d = join(d, limb(x, y, z, TR, KR, 0.15, 0.125), 0.06);
		d = join(d, limb(x, y, z, TL, KL, 0.15, 0.125), 0.06);
		d = join(d, limb(x, y, z, ER, WR, 0.105, 0.085), 0.03);
		d = join(d, limb(x, y, z, EL, WL, 0.105, 0.085), 0.03);
		d = join(d, limb(x, y, z, KR, AR, 0.125, 0.105), 0.03);
		d = join(d, limb(x, y, z, KL, AL, 0.125, 0.105), 0.03);
		// Helmet with the visor set in, and the neck ring.
		let head = ball(x - HEAD[0], y - HEAD[1], z - HEAD[2], 0.235);
		head = carve(head, visor(x, y, z) - 0.012, 0.015);
		head = min(head, visor(x, y, z));
		d = min(d, head);
		d = join(d, hypot(hypot(x, z - 0.02) - 0.185, y - 0.5) - 0.032, 0.012);
		// Life support on the back, control box in front.
		d = join(d, box(x, y - 0.26, z + 0.27, 0.24, 0.35, 0.12, 0.05), 0.02);
		d = join(d, box(x, y - 0.17, z - 0.21, 0.125, 0.085, 0.05, 0.015), 0.01);
		for (const s of [-0.07, 0, 0.07]) d = min(d, rod(x, y, z, s, 0.27, 0.24, s, 0.29, 0.25, 0.014));
		// Hoses curving from the chest to the back.
		const q = abs(x);
		d = min(d, rod(q, y, z, 0.1, 0.12, 0.25, 0.24, 0.02, 0.17, 0.02), rod(q, y, z, 0.24, 0.02, 0.17, 0.29, 0.06, -0.12, 0.02));
		// Gloves with fingers.
		for (const [w, e, open] of [[WR, ER, 1], [WL, EL, 0.4]]) {
			const [vx, vy, vz] = [w[0] - e[0], w[1] - e[1], w[2] - e[2]];
			const s = 1 / hypot(vx, vy, vz);
			const [ax, ay, az] = [vx * s, vy * s, vz * s];
			if (ball(x - w[0], y - w[1], z - w[2], 0.3) > 0.1) continue;
			d = join(d, rod(x, y, z, w[0], w[1], w[2], w[0] + ax * 0.03, w[1] + ay * 0.03, w[2] + az * 0.03, 0.098), 0.008);
			const [px, py, pz] = [w[0] + ax * 0.12, w[1] + ay * 0.12, w[2] + az * 0.12];
			d = join(d, egg(x - px, y - py, z - pz, 0.075, 0.085, 0.06), 0.03);
			for (let k = 0; k < 4; k++) {
				const o = (k - 1.5) * 0.036;
				const fan = (k - 1.5) * 0.028 * open;
				d = join(d, rod(x, y, z, px + o, py + ay * 0.05, pz + az * 0.05, px + o + ax * 0.12 + fan, py + ay * 0.13 + 0.02, pz + az * 0.13 + 0.04 * (1 - open), 0.022, 0.018), 0.014);
			}
			const out = w[0] > 0 ? -1 : 1;
			d = join(d, rod(x, y, z, px, py - 0.02, pz, px + out * 0.11, py + 0.05, pz + 0.04, 0.024, 0.02), 0.02);
		}
		// Boots with soles.
		for (const [a, turn] of [[AR, 0.06], [AL, -0.06]]) {
			const [bx, by, bz] = [x - a[0], y - a[1], z - a[2]];
			d = join(d, rod(bx, by, bz, 0, 0, 0, 0, -0.06, 0, 0.115, 0.105), 0.01);
			d = join(d, egg(bx - turn, by + 0.1, bz - 0.09, 0.1, 0.075, 0.18), 0.04);
			d = join(d, box(bx - turn * 0.9, by + 0.165, bz - 0.075, 0.1, 0.024, 0.185, 0.02), 0.01);
		}
		return d;
	};
	return new Skin().solid(f, [-0.8, -1.16, -0.46, 0.95, 1.08, 0.62], 27000, (x, y, z, nx, ny, nz) => {
		if (visor(x, y, z) < 0.006 && ball(x, y - 0.7, z - 0.05, 0.25) < 0.06) {
			// Dark glass with the reflection of a horizon.
			const lamp = smooth(0.06, 0.0, hypot(nx - 0.42, ny - 0.5) - 0.12);
			return [0.16 + 0.5 * smooth(0.1, 0.0, abs(ny + 0.12 + nx * nx * 0.3)) + 1.6 * lamp, 0];
		}
		const panel = z > 0.235 && abs(x) < 0.12 && abs(y - 0.17) < 0.08 ? (sin(x * 90) * sin(y * 90) > 0.1 ? 1.2 : 0.55) : 1;
		const pack = z < -0.17 && y > -0.1 ? 0.85 : 1;
		return [1.18 * panel * pack, 0.12];
	}, 4).place((x, y, z) => [x * 0.95 - 0.06, y * 0.95 + 0.04, z * 0.95]);
});

/** A humpback whale: grooved throat, long flippers, knobbly head, broad flukes. */
export const whale = object(() => {
	// Along the body, t from nose 0 to tail 1.
	const spine = (t) => [0.98 - 1.72 * t, 0.06 + 0.16 * sin(t * 2.6) - 0.1 * t + 0.3 * smooth(0.62, 1.1, t) ** 1.5];
	const high = (t) => 0.235 * sqrt(clamp(t / 0.27 + 0.06)) ** 0.9 * (1 - 0.88 * smooth(0.36, 0.99, t));
	const wide = (t) => 0.23 * sqrt(clamp(t / 0.3 + 0.08)) ** 0.9 * (1 - 0.92 * smooth(0.34, 0.97, t));
	/** A fin through points [x, y, z, chord]: broad along the body, thin across. */
	const wing = (points, thick) => {
		const parts = points.slice(1).map((b, k) => {
			const a = points[k];
			const long = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
			const s = [(b[0] - a[0]) / long, (b[1] - a[1]) / long, (b[2] - a[2]) / long];
			const size = sqrt(1 - s[0] * s[0]);
			const c = [size, (-s[0] * s[1]) / size, (-s[0] * s[2]) / size];
			return [a, b[3], long, s, c, [s[1] * c[2] - s[2] * c[1], s[2] * c[0] - s[0] * c[2], s[0] * c[1] - s[1] * c[0]]];
		});
		return (x, y, z) => {
			let d = 9;
			for (const [a, end, long, s, c, n] of parts) {
				const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
				const along = px * s[0] + py * s[1] + pz * s[2];
				const t = clamp(along / long);
				const chord = mix(a[3], end, t);
				const thin = chord * thick;
				d = join(d, (sqrt(((px * c[0] + py * c[1] + pz * c[2]) / chord) ** 2 + ((px * n[0] + py * n[1] + pz * n[2]) / thin) ** 2 + ((along - t * long) / (chord * 0.6)) ** 2) - 1) * thin, 0.015);
			}
			return d;
		};
	};
	const flipper = wing([[0.44, -0.03, 0.14, 0.085], [0.34, -0.17, 0.33, 0.088], [0.2, -0.32, 0.51, 0.072], [0.03, -0.43, 0.66, 0.026]], 0.2);
	const dorsal = wing([[-0.12, 0.2, 0, 0.12], [-0.17, 0.27, 0, 0.07], [-0.23, 0.31, 0, 0.018]], 0.28);
	const fluke = wing([[-0.76, 0.33, 0, 0.085], [-0.83, 0.36, 0.13, 0.105], [-0.93, 0.4, 0.27, 0.07], [-1.05, 0.43, 0.4, 0.016]], 0.17);
	const f = (x, y, pz) => {
		const z = abs(pz);
		const t = clamp((0.98 - x) / 1.72);
		const [, cy] = spine(t);
		const [h, w] = [high(t), wide(t)];
		const past = max(x - 0.98, -0.74 - x, 0);
		let d = (sqrt(((y - cy) / h) ** 2 + (z / w) ** 2 + (past / 0.03) ** 2) - 1) * min(h, w) * 0.8;
		// Mouth line, and grooves running back along the throat and belly.
		if (abs(d) < 0.06) {
			const low = (y - cy) / h;
			const a = atan2(z / w, -low);
			d += 0.011 * (0.5 + 0.5 * cos(a * 17)) * smooth(0.05, -0.25, low) * smooth(0.02, 0.1, t) * smooth(0.6, 0.42, t);
			const lip = -0.02 - 0.42 * smooth(0.14, 0.3, t) + 0.1 * sin(t * 9);
			d += 0.02 * smooth(0.05, 0.0, abs(low - lip)) * smooth(0.33, 0.27, t);
			// Knobs on the head.
			const [kx, kz] = [((x * 15) % 1) - 0.5, ((z * 15 + 0.5) % 1) - 0.5];
			d -= 0.012 * smooth(0.3, 0.05, hypot(kx, kz)) * smooth(0.26, 0.2, t) * smooth(0.1, 0.4, low);
		}
		d = join(d, flipper(x, y, z), 0.05);
		// Dorsal fin and the ridge behind it.
		d = join(d, dorsal(x, y, z), 0.04);
		// Flukes.
		d = join(d, fluke(x, y, z), 0.04);
		return d;
	};
	return new Skin().solid(f, [-1.14, -0.52, -0.74, 1.04, 0.52, 0.74], 27000, (x, y, z, nx, ny, nz) => {
		const t = clamp((0.98 - x) / 1.72);
		const [, cy] = spine(t);
		const under = smooth(0.0, -0.35, (y - cy) / high(t));
		const patch = 0.5 + 0.5 * sin(x * 23 + 3 * sin(z * 11 + y * 9)) * sin(z * 19 + y * 14);
		const eye = hypot(x - 0.62, y - 0.03, abs(z) - 0.2) < 0.022 ? 0.1 : 1;
		const flap = abs(z) > 0.24 ? 0.45 + 0.3 * patch : 1;
		// Barnacle spots and light from the waves above.
		const waves = 1 + 0.35 * max(0, ny) * sin(x * 13 + 2.5 * sin(z * 9)) * sin(z * 15 + 2 * sin(x * 8));
		return [(0.85 + 0.55 * under * (0.7 + 0.3 * patch)) * eye * flap * waves + 0.1, 0.3];
	}, 6);
});

/** A sports car: glass cabin, wheel arches, spoked wheels, lamps and vents. */
export const car = object(() => {
	// Side outline: heights of the body and the cabin along x (front is +x).
	const curve = (points) => (x) => {
		if (x <= points[0][0]) return points[0][1];
		for (let k = 1; k < points.length; k++) {
			const [bx, by] = points[k];
			const [ax, ay] = points[k - 1];
			if (x <= bx) return mix(ay, by, smooth(ax, bx, x));
		}
		return points.at(-1)[1];
	};
	const deck = curve([[-1, 0.24], [-0.9, 0.285], [-0.6, 0.29], [-0.3, 0.235], [0.25, 0.225], [0.6, 0.235], [0.85, 0.16], [1, 0.07]]);
	const roof = curve([[-0.86, 0.25], [-0.45, 0.385], [-0.12, 0.455], [0.1, 0.44], [0.52, 0.21]]);
	const half = curve([[-1, 0.36], [-0.85, 0.43], [-0.6, 0.45], [-0.15, 0.415], [0.3, 0.42], [0.62, 0.445], [0.88, 0.4], [1, 0.3]]);
	const WHEELS = [-0.6, 0.62];
	const [R, WY] = [0.182, -0.07];
	const f = (x, y, pz) => {
		const z = abs(pz);
		// Body: rounded shoulders, sides tucked in toward the ground.
		const w = half(x) - 0.05 * smooth(0.05, -0.16, y) - 0.02 * smooth(0.12, 0.25, y);
		const [p, q, s] = [abs(x) - 0.985 + 0.07 * (z / 0.45) ** 2 + 0.07, max(y - deck(x), -0.165 - y) + 0.06, z - w + 0.06];
		let d = sqrt(max(p, 0) ** 2 + max(q, 0) ** 2 + max(s, 0) ** 2) + min(max(p, q, s), 0) - 0.06;
		const top = roof(x);
		const cw = 0.36 - 0.42 * max(0, y - 0.2) ** 0.9;
		const [cq, cs] = [y - top + 0.05, z - cw + 0.05];
		const cab = max(sqrt(max(cq, 0) ** 2 + max(cs, 0) ** 2) + min(max(cq, cs), 0) - 0.05, x - 0.52, -0.9 - x, 0.1 - y);
		d = join(d, cab * 0.85, 0.03);
		// Swelling fenders over the wheels, and the scoop in the door.
		for (const wx of WHEELS) d = join(d, egg(x - wx, y - 0.1, z - 0.33, 0.29, 0.155, 0.125), 0.09);
		d = carve(d, egg(x + 0.2, y - 0.06, z - 0.47, 0.24, 0.055, 0.05), 0.04);
		d = carve(d, box(x + 0.36, y - 0.13, z - 0.45, 0.055, 0.05, 0.05, 0.02), 0.02);
		// Mouth and splitter in front, exhaust and diffuser behind.
		d = carve(d, box(x - 1, y + 0.045, z, 0.07, 0.035, 0.2, 0.02), 0.015);
		d = carve(d, box(x - 0.97, y + 0.05, z - 0.3, 0.06, 0.035, 0.05, 0.015), 0.015);
		d = carve(d, box(x + 1, y + 0.1, z, 0.06, 0.04, 0.3, 0.02), 0.015);
		d = min(d, box(x - 0.84, y + 0.155, z, 0.13, 0.012, 0.36 - 0.5 * max(0, x - 0.8), 0.01));
		// Rear wing on two posts.
		d = min(d, box(x + 0.9, y - 0.4 - (x + 0.9) * -0.15, z, 0.09, 0.012, 0.4, 0.01), box(x + 0.88, y - 0.34, z - 0.25, 0.03, 0.07, 0.01, 0.005), box(x + 0.9, y - 0.385, z - 0.4, 0.09, 0.04, 0.008, 0.005));
		// Mirrors.
		d = min(d, egg(x - 0.26, y - 0.3, z - 0.43, 0.035, 0.028, 0.045), rod(x, y, z, 0.27, 0.25, 0.34, 0.26, 0.29, 0.41, 0.01));
		for (const wx of WHEELS) {
			const r = hypot(x - wx, y - WY);
			d = carve(d, max(r - R - 0.025, 0.2 - z), 0.012);
			// Tire, rim, ten spokes, hub and brake disc.
			const side = z - 0.345;
			const [tr, tz] = [abs(r - 0.155) - 0.027 + 0.018, abs(side) - 0.08 + 0.018];
			d = min(d, sqrt(max(tr, 0) ** 2 + max(tz, 0) ** 2) + min(max(tr, tz), 0) - 0.018);
			if (r < 0.15) {
				const a = atan2(y - WY, x - wx);
				const turn = ((a / TAU) * 10 + 20) % 1;
				const spoke = max(abs(turn - 0.5) * r * 0.62 - 0.009, abs(z - 0.4 + (0.13 - r) * 0.12) - 0.008);
				d = min(d, max(spoke, r - 0.135), max(abs(r - 0.13) - 0.007, abs(z - 0.375) - 0.04), max(r - 0.026, abs(z - 0.392) - 0.014), max(r - 0.1, abs(z - 0.335) - 0.008));
			}
		}
		return d;
	};
	return new Skin().solid(f, [-1.06, -0.27, -0.5, 1.06, 0.53, 0.5], 32000, (x, y, pz, nx, ny, nz) => {
		const z = abs(pz);
		for (const wx of WHEELS) {
			const r = hypot(x - wx, y - WY);
			if (r < R + 0.008 && z > 0.24) return r > 0.138 ? [0.22, 0.05] : z > 0.37 ? [1.3, 0.6] : [0.45, 0.3];
		}
		// Glass: windshield, side and rear windows, with a pillar between.
		const top = roof(x);
		if (y > deck(x) + 0.018 && y < top - 0.025 && x < 0.5 && x > -0.75 && z < 0.4) {
			const pillar = nz * Math.sign(pz) > 0.5 && (abs(x + 0.2 + (y - 0.3) * 0.5) < 0.022 || y < deck(x) + 0.03);
			if (!pillar) return [0.2 + 0.5 * smooth(0.05, 0.0, abs(y - 0.33 - x * 0.16 + z * 0.1)), 0.5];
		}
		// Lamps.
		if (x > 0.74 && x < 0.93 && z > 0.24 && z < 0.4 && ny > 0.2 && abs(y - deck(x) + 0.03) < 0.05 && abs(z - 0.2 - (x - 0.7) * 0.2 - 0.1) < 0.045) return [2.4, 0];
		if (x < -0.96 && abs(y - 0.19) < 0.02 && z < 0.36) return [2.6, 0];
		// Seams of the door, hood and engine cover.
		const seam = (z > 0.33 && y > -0.12 && y < 0.24 && (abs(x - 0.3 + (y - 0.1) * 0.25) < 0.006 || abs(x + 0.26 - (y - 0.1) * 0.35) < 0.006))
			|| (ny > 0.6 && x > 0.5 && abs(z - 0.27 + (x - 0.5) * 0.12) < 0.006) || (ny > 0.5 && x < -0.72 && abs(((x * 26) % 1) + 0.5) < 0.12 && z < 0.2);
		return [seam ? 0.25 : 0.98, 0.9];
	}, 8).place((x, y, z) => [x, y - 0.1, z]);
});
