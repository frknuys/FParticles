/**
 * Ready-made shapes and ways to make your own. Each takes (random, count) and returns count
 * points, or { points, heat, solid }: heat is the light on every point, and solid means
 * that the far side is hidden.
 * Local space is roughly -1..1; y down, z toward the viewer. Only fromText needs the DOM.
 */
export { astronaut, car, nautilus, rose, skull, whale } from './objects.js';

/** Turns an SVG path into corners. Only uppercase M L H V C Z. */
function outline(path) {
	const loops = [];
	let loop = [];
	let x = 0;
	let y = 0;
	for (const [, command, rest] of path.matchAll(/([a-z])([^a-z]*)/gi)) {
		const n = (rest.match(/-?(\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
		if (command === 'M') loops.push((loop = []));
		if (command === 'Z') continue;
		if (command === 'C') {
			for (let k = 0; k < n.length; k += 6) {
				const [ax, ay, bx, by, ex, ey] = n.slice(k, k + 6);
				for (let step = 1; step <= 24; step++) {
					const t = step / 24;
					const u = 1 - t;
					const at = (p0, p1, p2, p3) => u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
					loop.push([at(x, ax, bx, ex), at(y, ay, by, ey)]);
				}
				[x, y] = [ex, ey];
			}
			continue;
		}
		if (!'MLHV'.includes(command)) throw new Error(`FParticles: unsupported command in path: ${command}`);
		const step = command === 'H' || command === 'V' ? 1 : 2;
		for (let k = 0; k < n.length; k += step) {
			if (command === 'H') x = n[k];
			else if (command === 'V') y = n[k];
			else [x, y] = [n[k], n[k + 1]];
			loop.push([x, y]);
		}
	}
	return loops;
}

/** For an area given by its corners, (x, y) => is it inside? Edges are prepared once;
 * each horizontal slice looks only at the edges that pass through it. */
function area(loops) {
	const edges = [];
	for (const loop of loops) loop.forEach((a, k) => {
		const b = loop.at(k - 1);
		if (a[1] !== b[1]) edges.push([a, b]);
	});
	const ys = edges.flatMap(([a, b]) => [a[1], b[1]]);
	const top = ys.reduce((least, y) => Math.min(least, y), Infinity);
	const tall = ys.reduce((most, y) => Math.max(most, y), -Infinity) - top;
	const SLICES = 64;
	const slice = (y) => Math.floor(((y - top) / tall) * SLICES);
	const slices = Array.from({ length: SLICES + 1 }, () => []);
	for (const [a, b] of edges) {
		const last = slice(Math.max(a[1], b[1]));
		for (let k = slice(Math.min(a[1], b[1])); k <= last; k++) slices[k].push(a[0], a[1], b[0], b[1]);
	}
	return (x, y) => {
		const near = slices[slice(y)];
		let inside = false;
		for (let k = 0; k < (near?.length ?? 0); k += 4) {
			const ay = near[k + 1];
			const by = near[k + 3];
			if (ay > y !== by > y && x < ((near[k + 2] - near[k]) * (y - ay)) / (by - ay) + near[k]) inside = !inside;
		}
		return inside;
	};
}

/** From an SVG path (such as a logo): filled, slightly thick. size: half of its longer side. */
export const fromPath = (path, size = 1) => (random, count) => {
	const loops = outline(path);
	const all = loops.flat();
	const xs = all.map((p) => p[0]);
	const ys = all.map((p) => p[1]);
	const left = Math.min(...xs);
	const top = Math.min(...ys);
	const wide = Math.max(...xs) - left;
	const tall = Math.max(...ys) - top;
	const scale = (2 * size) / Math.max(wide, tall);
	const inside = area(loops);
	const out = new Float32Array(count * 3);
	let missed = 0;
	for (let i = 0; i < count; ) {
		const x = left + random() * wide;
		const y = top + random() * tall;
		if (!inside(x, y)) {
			// This many misses in a row: there is no inside. Otherwise the search would never end.
			if (++missed > 100000) throw new Error('FParticles: the path is empty inside; it must enclose an area');
			continue;
		}
		missed = 0;
		out.set([(x - left - wide / 2) * scale, (y - top - tall / 2) * scale, (random() - 0.5) * 0.1], i * 3);
		i++;
	}
	return out;
};

/** The frknuys logo. Source: frknuys.com/static/logo.svg. */
export const logo = fromPath(
	'M70 30H230L213 88H200C203 62 194 44 176 44H172.8L155.4 102H204L199.8 116H151.2L141 150C128 193.3 103 216 62 216C30.5 216 5 190.5 5 159C5 127.5 30.5 102 62 102H83.4L79.2 116H62C38.3 116 19 135.3 19 159C19 170.4 23.5 181.3 31.6 189.4C45 202.8 66 200 73.5 175L112.8 44H65.8Z',
	0.98,
);

/** From an image: the green channel is the density; more of it draws more particles. */
export const fromPixels = ({ data, width, height }, size = 1) => (random, count) => {
	const sums = new Float64Array(width * height);
	let total = 0;
	for (let i = 0; i < sums.length; i++) sums[i] = total += data[i * 4 + 1];
	if (!total) throw new Error('FParticles: the image is empty (the green channel is the density)');
	const out = new Float32Array(count * 3);
	for (let n = 0; n < count; n++) {
		const target = random() * total;
		let low = 0;
		let high = sums.length - 1;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (sums[middle] <= target) low = middle + 1;
			else high = middle;
		}
		const x = (low % width) + random();
		const y = Math.floor(low / width) + random();
		out.set([((x / width) * 2 - 1) * size, (((y / height) * 2 - 1) * size * height) / width, (random() - 0.5) * 0.12], n * 3);
	}
	return out;
};

/** From text: dense edges, sparse inside. */
export const fromText = (text, { font = '700 200px system-ui, sans-serif', size = 1.5 } = {}) => {
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	ctx.font = font;
	const box = ctx.measureText(text);
	canvas.width = Math.ceil(box.width) + 40;
	canvas.height = Math.ceil(box.actualBoundingBoxAscent + box.actualBoundingBoxDescent) + 40;
	ctx.font = font;
	ctx.fillStyle = 'rgb(0 70 0)';
	ctx.fillText(text, 20, 20 + box.actualBoundingBoxAscent);
	ctx.strokeStyle = 'rgb(0 255 0)';
	ctx.lineWidth = 4;
	ctx.strokeText(text, 20, 20 + box.actualBoundingBoxAscent);
	return fromPixels(ctx.getImageData(0, 0, canvas.width, canvas.height), size);
};
