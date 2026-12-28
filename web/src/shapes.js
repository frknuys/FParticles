/**
 * Hazır şekiller: gerçek nesneler, parçalarından kurulur. Her biri (random, count)
 * alır, count tane nokta döndürür; dönen parçası olan { points, spin } döndürür.
 * Yerel uzay kabaca -1..1; y aşağı, z göze doğru. Yalnızca fromText DOM ister.
 */
const TAU = Math.PI * 2;

/**
 * Parça: { area, at(random), spin }. Tane sayısı yüzeyle orantılı paylaşılır; dense
 * ince ama önemli parçaları (tel, perde, damar) belirginleştirir.
 */
const assemble = (parts) => (random, count) => {
	const list = typeof parts === 'function' ? parts(random) : parts;
	const points = new Float32Array(count * 3);
	const spin = new Float32Array(count);
	const total = list.reduce((sum, part) => sum + part.area, 0);
	let i = 0;
	let owed = 0;
	for (const part of list) {
		owed += (part.area / total) * count;
		for (; i < Math.round(owed) && i < count; i++) {
			points.set(part.at(random), i * 3);
			spin[i] = part.spin ?? 0;
		}
	}
	for (; i < count; i++) points.set(list[0].at(random), i * 3);
	return { points, spin };
};

const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Köşelerden geçen boru. thick: yarıçap ya da (0..1) => yarıçap. */
function tube(corners, thick, dense = 1, spin = 0) {
	const radius = typeof thick === 'function' ? thick : () => thick;
	const ends = [0];
	for (let k = 1; k < corners.length; k++) {
		const [a, b] = [corners[k - 1], corners[k]];
		ends.push(ends[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
	}
	const long = ends.at(-1);
	return {
		area: long * TAU * radius(0.5) * dense,
		spin,
		at(random) {
			const along = random() * long;
			let k = 1;
			while (k < ends.length - 1 && ends[k] < along) k++;
			const [a, b] = [corners[k - 1], corners[k]];
			const span = ends[k] - ends[k - 1] || 1;
			const [x, y, z] = between(a, b, (along - ends[k - 1]) / span);
			// Boruya dik iki yön.
			const d = [(b[0] - a[0]) / span, (b[1] - a[1]) / span, (b[2] - a[2]) / span];
			const side = Math.abs(d[2]) < 0.9 ? [d[1], -d[0], 0] : [0, d[2], -d[1]];
			const size = Math.hypot(...side);
			const u = side.map((v) => v / size);
			const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
			const turn = random() * TAU;
			const r = radius(along / long);
			const c = Math.cos(turn) * r;
			const s = Math.sin(turn) * r;
			return [x + u[0] * c + w[0] * s, y + u[1] * c + w[1] * s, z + u[2] * c + w[2] * s];
		},
	};
}

/** Ekrana bakan halka. */
function ring(x, y, z, big, thick, dense = 1, spin = 0) {
	return {
		area: TAU * big * TAU * thick * dense,
		spin,
		at(random) {
			const a = random() * TAU;
			const b = random() * TAU;
			const r = big + Math.cos(b) * thick;
			return [x + Math.cos(a) * r, y + Math.sin(a) * r, z + Math.sin(b) * thick];
		},
	};
}

/** Yuvarlak ya da uzamış top (yüzeyi). */
function ball([x, y, z], [rx, ry, rz], dense = 1) {
	return {
		area: ((rx * ry + ry * rz + rx * rz) / 3) * 2 * TAU * dense,
		at(random) {
			const up = random() * 2 - 1;
			const a = random() * TAU;
			const r = Math.sqrt(1 - up * up);
			return [x + Math.cos(a) * r * rx, y + up * ry, z + Math.sin(a) * r * rz];
		},
	};
}

/** Dört köşeli yüzey. */
function sheet(a, b, c, d, dense = 1) {
	const side = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
	return {
		area: ((side(a, b) + side(c, d)) / 2) * ((side(b, c) + side(d, a)) / 2) * dense,
		at(random) {
			const u = random();
			return between(between(a, b, u), between(d, c, u), random());
		},
	};
}

/** Kenarları verilen alanın içi; place noktayı uzaya koyar. */
function filled(loop, place, dense = 1) {
	const xs = loop.map((p) => p[0]);
	const ys = loop.map((p) => p[1]);
	const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	let area = 0;
	loop.forEach(([x, y], k) => {
		const [u, v] = loop[(k + 1) % loop.length];
		area += (x * v - u * y) / 2;
	});
	return {
		area: Math.abs(area) * dense,
		at(random) {
			for (;;) {
				const x = mix(left, right, random());
				const y = mix(top, bottom, random());
				if (within([loop], x, y)) return place(x, y, random);
			}
		},
	};
}

const arc = (x, y, z, r, from, to, steps = 40) => Array.from({ length: steps + 1 }, (_, k) => {
	const a = mix(from, to, k / steps);
	return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
});

/** Dişli: gövde halkası, dişler, kollar ve göbek. */
function gear(x, y, z, r, teeth, spin = 0) {
	const rim = [];
	for (let k = 0; k <= teeth * 4; k++) {
		const a = (k / (teeth * 4)) * TAU;
		const out = k % 4 < 2 ? r : r * (1 - 2.6 / teeth);
		rim.push([x + Math.cos(a) * out, y + Math.sin(a) * out, z]);
	}
	const parts = [tube(rim, 0.006, 1.6, spin), ring(x, y, z, r * 0.78, 0.008, 1.4, spin), ring(x, y, z, r * 0.16, 0.012, 1.4, spin)];
	for (let k = 0; k < 5; k++) {
		const a = (k / 5) * TAU + r * 9;
		const at = (d) => [x + Math.cos(a) * d, y + Math.sin(a) * d, z];
		parts.push(tube([at(r * 0.16), at(r * 0.78)], 0.012, 1.2, spin));
	}
	return parts;
}

/** Yol bisikleti: telli jantlar, kadro, zincir, gidon. */
export const bicycle = assemble(() => {
	const back = [-0.62, 0.36];
	const front = [0.64, 0.36];
	const pedal = [-0.1, 0.4];
	const seat = [-0.25, -0.24];
	const head = [0.42, -0.3];
	const neck = [0.465, -0.13];
	const at = ([x, y], z = 0) => [x, y, z];
	const parts = [];
	for (const [x, y] of [back, front]) {
		parts.push(ring(x, y, 0, 0.44, 0.024, 1), ring(x, y, 0, 0.395, 0.01, 1.3), ring(x, y, 0.035, 0.03, 0.008, 1.5), ring(x, y, -0.035, 0.03, 0.008, 1.5));
		for (let k = 0; k < 28; k++) {
			// Teller göbeğe teğet bağlanır, bir önden bir arkadan.
			const a = (k / 28) * TAU;
			const b = a + (k % 4 < 2 ? 1.1 : -1.1);
			parts.push(tube([[x + Math.cos(b) * 0.03, y + Math.sin(b) * 0.03, k % 2 ? 0.035 : -0.035], [x + Math.cos(a) * 0.39, y + Math.sin(a) * 0.39, 0]], 0.0025, 2.6));
		}
	}
	parts.push(
		tube([at(pedal), at(seat)], 0.02, 1.5), tube([at(seat), at(head)], 0.02, 1.5), tube([at(pedal), at(neck)], 0.025, 1.5),
		tube([at(head), at(neck)], 0.027, 1.5), tube([at(seat), [-0.285, -0.37, 0]], 0.014, 1.6),
	);
	for (const z of [-0.05, 0.05]) {
		parts.push(
			tube([at(pedal, z * 0.6), at(back, z)], 0.012, 1.6), tube([at(seat, z * 0.4), at(back, z)], 0.01, 1.6),
			tube([at(neck, z), [0.5, 0.05, z], [0.55, 0.22, z], at(front, z)], 0.014, 1.6),
		);
	}
	// Sele: burnu ince, arkası geniş.
	parts.push(sheet([-0.44, -0.4, -0.075], [-0.44, -0.4, 0.075], [-0.14, -0.385, 0.014], [-0.14, -0.385, -0.014], 2.6));
	parts.push(tube([[-0.44, -0.4, -0.075], [-0.14, -0.385, -0.014], [-0.14, -0.385, 0.014], [-0.44, -0.4, 0.075], [-0.44, -0.4, -0.075]], 0.012, 1.4));
	// Yarış gidonu: öne uzanır, aşağı kıvrılır.
	parts.push(tube([at(head), [0.4, -0.38, 0], [0.5, -0.41, 0]], 0.016, 1.5), tube([[0.5, -0.41, -0.2], [0.5, -0.41, 0.2]], 0.014, 1.5));
	for (const z of [-0.2, 0.2]) {
		parts.push(tube([[0.5, -0.41, z], [0.6, -0.41, z], ...arc(0.6, -0.315, z, 0.095, -TAU / 4, TAU / 4, 12), [0.5, -0.215, z]], 0.014, 1.5));
		parts.push(tube([[0.67, -0.4, z], [0.7, -0.33, z], [0.68, -0.25, z]], 0.007, 1.5));
	}
	// Aynakol, zincir, pedallar.
	parts.push(...gear(pedal[0], pedal[1], 0.055, 0.105, 34), ring(back[0], back[1], 0.055, 0.045, 0.006, 1.2));
	parts.push(tube([[pedal[0], pedal[1] - 0.105, 0.055], [back[0], back[1] - 0.045, 0.055]], 0.005, 2), tube([[pedal[0], pedal[1] + 0.105, 0.055], [back[0], back[1] + 0.045, 0.055]], 0.005, 2));
	for (const side of [1, -1]) {
		const end = [pedal[0] + side * 0.14, pedal[1] + side * 0.1, side * 0.08];
		parts.push(tube([at(pedal, side * 0.08), end], 0.013, 1.5), sheet([end[0] - 0.05, end[1], end[2]], [end[0] + 0.05, end[1], end[2]], [end[0] + 0.05, end[1], end[2] + side * 0.08], [end[0] - 0.05, end[1], end[2] + side * 0.08], 2.5));
	}
	return parts;
});

/** Cep saati: içi açık, dişlileri görünür. Saniye ibresi gerçek hızında döner. */
export const watch = assemble(() => {
	const parts = [ring(0, 0, 0, 0.93, 0.035, 0.7), ring(0, 0, 0.05, 0.86, 0.008, 1.2)];
	const mark = (a, from, to, thick, dense) => tube([[Math.cos(a) * from, Math.sin(a) * from, 0.04], [Math.cos(a) * to, Math.sin(a) * to, 0.04]], thick, dense);
	for (let k = 0; k < 60; k++) parts.push(k % 5 ? mark((k / 60) * TAU, 0.8, 0.84, 0.004, 1.6) : mark((k / 60) * TAU, 0.73, 0.84, 0.016, 1.3));
	// Kurma kolu ve halkası.
	parts.push(tube([[0, -0.96, 0], [0, -1.02, 0]], 0.045, 1), tube([[0, -1.02, 0], [0, -1.11, 0]], 0.08, 1), ring(0, -1.19, 0, 0.15, 0.018, 1.2));
	// Dişli takımı: birbirine değen çarklar.
	parts.push(...gear(-0.34, -0.06, -0.08, 0.34, 34), ...gear(0.24, -0.36, -0.1, 0.31, 30), ...gear(0.4, 0.27, -0.08, 0.3, 30), ...gear(-0.2, 0.45, -0.1, 0.2, 20), ...gear(0.09, 0.57, -0.06, 0.11, 12));
	// İbreler: 10'u 10 geçiyor. Yalnızca saniyeninki gözle görülür hızda döner.
	const hand = (turn, back, long, thick, z, speed) => {
		const a = (turn - 0.25) * TAU;
		const at = (d) => [Math.cos(a) * d, Math.sin(a) * d, z];
		return tube([at(-back), at(long)], (t) => thick * (1 - 0.7 * t), 2.2, speed);
	};
	parts.push(hand(10.17 / 12, 0.08, 0.46, 0.028, 0.06, TAU / 43200), hand(10 / 60, 0.1, 0.7, 0.022, 0.08, TAU / 3600), hand(35 / 60, 0.18, 0.78, 0.009, 0.1, TAU / 60));
	parts.push(ball([0, 0, 0.09], [0.04, 0.04, 0.03], 2));
	// Denge yayı.
	const coil = Array.from({ length: 160 }, (_, k) => [0.4 + Math.cos(k * 0.2) * k * 0.0011, 0.27 + Math.sin(k * 0.2) * k * 0.0011, -0.04]);
	parts.push(tube(coil, 0.003, 2));
	return parts;
});

/** Yolcu uçağı: gövde, pencereler, ok açılı kanatlar, motorlar, kuyruk. */
export const airplane = assemble(() => {
	const body = (t) => 0.115 * Math.min(1, Math.sqrt(t / 0.1 + 0.002)) * (t > 0.66 ? 1 - ((t - 0.66) / 0.34) ** 1.5 * 0.88 : 1);
	const spine = Array.from({ length: 41 }, (_, k) => {
		const t = k / 40;
		return [1.1 - t * 2.2, t > 0.66 ? -(((t - 0.66) / 0.34) ** 1.5) * 0.075 : 0, 0];
	});
	const parts = [tube(spine, body, 1.5)];
	const outlineOf = (corners, thick, dense) => tube([...corners, corners[0]], thick, dense);
	for (const side of [1, -1]) {
		const wing = [[0.3, 0.05, 0.1], [-0.36, -0.04, 1.08], [-0.48, -0.04, 1.08], [-0.3, 0.05, 0.1]].map(([x, y, z]) => [x, y, z * side]);
		parts.push(sheet(...wing, 1.3), outlineOf(wing, 0.009, 1.4));
		// Kanat arkasındaki kapakçık çizgisi ve kıvrık uç.
		parts.push(tube([between(wing[0], wing[3], 0.72), between(wing[1], wing[2], 0.7)], 0.003, 2));
		parts.push(sheet(wing[1], wing[2], [-0.56, -0.17, 1.12 * side], [-0.48, -0.17, 1.12 * side], 1.2));
		const tail = [[-0.86, -0.06, 0.03], [-1.1, -0.09, 0.4], [-1.18, -0.09, 0.4], [-1.06, -0.06, 0.03]].map(([x, y, z]) => [x, y, z * side]);
		parts.push(sheet(...tail, 1.4), outlineOf(tail, 0.007, 1.4));
		// Motor: ağzı geniş, arkası dar; önünde pervane kanatları.
		const z = 0.37 * side;
		parts.push(tube([[0.3, 0.13, z], [0.0, 0.12, z]], (t) => 0.068 - 0.03 * t ** 2, 1), tube([[0.31, 0.13, z], [0.3, 0.13, z]], 0.07, 4));
		for (let k = 0; k < 12; k++) {
			const a = (k / 12) * TAU;
			parts.push(tube([[0.28, 0.13, z], [0.28, 0.13 + Math.cos(a) * 0.06, z + Math.sin(a) * 0.06]], 0.003, 1.6));
		}
		parts.push(sheet([0.12, 0.02, z], [-0.08, 0.02, z], [-0.02, 0.07, z], [0.16, 0.07, z], 1));
		// Pencereler ve kapılar gövdenin yanında.
		for (let k = 0; k < 34; k++) parts.push(ball([0.8 - k * 0.04, -0.03, 0.112 * side], [0.009, 0.014, 0.004], 5));
		for (const x of [0.87, -0.6]) parts.push(tube([[x, -0.06, 0.105 * side], [x + 0.05, -0.06, 0.105 * side], [x + 0.05, 0.05, 0.105 * side], [x, 0.05, 0.105 * side], [x, -0.06, 0.105 * side]], 0.004, 1.6));
		parts.push(sheet([1.06, -0.035, 0.03 * side], [1.0, -0.07, 0.035 * side], [0.97, -0.06, 0.075 * side], [1.03, -0.03, 0.06 * side], 4));
	}
	const fin = [[-0.72, -0.1, 0], [-1.06, -0.5, 0], [-1.2, -0.5, 0], [-1.07, -0.08, 0]];
	parts.push(sheet(...fin, 1.8), outlineOf(fin, 0.01, 1.4));
	return parts;
});

/** Akustik gitar: gövde, ses deliği, perdeler, altı tel, burgular. */
export const guitar = assemble(() => {
	const half = 'M0 1.12C0.34 1.12 0.5 0.95 0.48 0.68C0.46 0.48 0.3 0.42 0.3 0.24C0.3 0.1 0.38 0.06 0.36 -0.12C0.34 -0.28 0.18 -0.32 0 -0.32';
	const right = outline(half)[0];
	const body = [...right, ...right.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
	const HOLE = 0.13;
	// Hafif yatık durur, askıdaki gibi.
	const lean = (part) => ({ ...part, at(random) {
		const [x, y, z] = part.at(random);
		return [x * 0.92 - (y - 0.1) * 0.39, x * 0.39 + (y - 0.1) * 0.92 + 0.05, z];
	} });
	const front = filled(body, (x, y) => [x, y, 0.1], 0.8);
	const parts = [
		{ ...front, at(random) {
			for (;;) {
				const p = front.at(random);
				if (Math.hypot(p[0], p[1] - 0.17) > HOLE) return p;
			}
		} },
		filled(body, (x, y) => [x, y, -0.1], 0.35),
		// Yan duvar ve kenar şeritleri.
		{ area: 0.55, at(random) {
			const k = Math.floor(random() * body.length);
			const [a, b] = [body[k], body[(k + 1) % body.length]];
			const t = random();
			return [mix(a[0], b[0], t), mix(a[1], b[1], t), random() * 0.2 - 0.1];
		} },
		tube([...body, body[0]].map(([x, y]) => [x, y, 0.1]), 0.01, 1.8),
		tube([...body, body[0]].map(([x, y]) => [x, y, -0.1]), 0.008, 1),
		ring(0, 0.17, 0.1, HOLE, 0.006, 2.4), ring(0, 0.17, 0.1, HOLE + 0.03, 0.005, 2.2), ring(0, 0.17, 0.1, HOLE + 0.045, 0.004, 2),
		// Köprü.
		sheet([-0.17, 0.62, 0.12], [0.17, 0.62, 0.12], [0.17, 0.68, 0.12], [-0.17, 0.68, 0.12], 4), tube([[-0.12, 0.63, 0.13], [0.12, 0.63, 0.13]], 0.007, 2),
		// Sap: klavye ve yuvarlak arkası.
		sheet([-0.045, -1.0, 0.125], [0.045, -1.0, 0.125], [0.057, 0.04, 0.125], [-0.057, 0.04, 0.125], 1.8),
		tube([[0, -1.0, 0.09], [0, -0.3, 0.09]], 0.04, 0.7),
		sheet([-0.06, -1.0, 0.11], [0.06, -1.0, 0.11], [0.08, -1.27, 0.07], [-0.08, -1.27, 0.07], 3),
	];
	// Perdeler gerçek aralığıyla: her biri telin 17,8'de birini alır.
	const LONG = 1.63;
	for (let k = 1; k <= 19; k++) {
		const y = -1.0 + LONG * (1 - 2 ** (-k / 12));
		parts.push(tube([[-0.05, y, 0.13], [0.05, y, 0.13]], 0.004, 2.4));
		if ([3, 5, 7, 9, 12, 15].includes(k)) parts.push(ball([0, y - 0.022, 0.13], [0.01, 0.01, 0.003], 7));
	}
	for (let k = 0; k < 6; k++) {
		const u = (k - 2.5) / 2.5;
		const side = u < 0 ? -1 : 1;
		const high = -1.08 - (side < 0 ? k : 5 - k) * 0.065;
		parts.push(tube([[u * 0.055, 0.64, 0.15], [u * 0.036, -1.0, 0.14], [side * 0.05, high, 0.11]], 0.0025, 2.8));
		parts.push(tube([[side * 0.06, high, 0.09], [side * 0.125, high, 0.09]], 0.006, 2), ball([side * 0.145, high, 0.09], [0.025, 0.016, 0.012], 3));
	}
	return parts.map(lean);
});

/** Kral kelebeği: damarlı kanatlar, benekli kenar, gövde, duyargalar. */
export const butterfly = assemble(() => {
	const fore = outline('M0.04 -0.12C0.2 -0.5 0.62 -0.92 1.0 -0.94C1.12 -0.92 1.1 -0.7 1.0 -0.5C0.92 -0.3 0.86 -0.14 0.72 -0.04C0.5 0.06 0.22 0.06 0.04 0.02')[0];
	const hind = outline('M0.04 0.0C0.26 0.06 0.52 0.04 0.68 0.04C0.82 0.14 0.82 0.36 0.72 0.52C0.62 0.7 0.46 0.86 0.34 0.84C0.2 0.76 0.08 0.44 0.04 0.18')[0];
	const parts = [];
	for (const side of [1, -1]) {
		// Kanatlar gövdeden yukarı doğru açılır.
		const place = (x, y) => [x * side, y, Math.abs(x) * 0.42 - 0.05];
		for (const [wing, root, tips] of [[fore, [0.05, -0.06], 9], [hind, [0.05, 0.08], 8]]) {
			const line = [...wing, wing[0]].map(([x, y]) => place(x, y));
			parts.push(filled(wing, place, 0.6), tube(line, 0.011, 2));
			const middle = [wing.reduce((sum, p) => sum + p[0], 0) / wing.length, wing.reduce((sum, p) => sum + p[1], 0) / wing.length];
			// Damarlar kökten ayrılıp kenara varır.
			const cell = [mix(root[0], middle[0], 0.75), mix(root[1], middle[1], 0.75)];
			const rim = (t) => wing[Math.round(mix(wing.length * 0.22, wing.length * 0.86, t))];
			for (let k = 0; k < tips; k++) {
				const [ex, ey] = rim(k / (tips - 1));
				const u = (k / (tips - 1) - 0.5) * 0.3;
				const bend = [cell[0] - u * (middle[1] - root[1]), cell[1] + u * (middle[0] - root[0])];
				parts.push(tube([place(...root), place(...bend), place(ex, ey)], 0.005, 2.4));
			}
			// Kenar bandı: içeride ikinci çizgi, arasında iki sıra benek.
			const pull = (t, d) => {
				const [x, y] = rim(t);
				return place(mix(x, middle[0], d), mix(y, middle[1], d));
			};
			parts.push(tube(Array.from({ length: 40 }, (_, k) => pull(k / 39, 0.2)), 0.007, 2));
			for (let k = 0; k < 15; k++) parts.push(ball(pull((k + 0.5) / 15, 0.07), [0.012, 0.012, 0.004], 5), ball(pull((k + 0.5) / 15, 0.14), [0.009, 0.009, 0.004], 5));
		}
		parts.push(tube([[0.015 * side, -0.24, 0], [0.08 * side, -0.42, 0.06], [0.2 * side, -0.62, 0.1]], 0.005, 2.4), ball([0.205 * side, -0.63, 0.1], [0.016, 0.02, 0.016], 4));
	}
	parts.push(ball([0, -0.2, 0], [0.045, 0.045, 0.045], 2), ball([0, -0.05, 0], [0.06, 0.13, 0.06], 2), ball([0, 0.27, -0.02], [0.042, 0.24, 0.042], 2));
	for (let k = 0; k < 7; k++) parts.push(tube(arc(0, 0, 0, 0.043 - Math.abs(k - 2) * 0.003, 0, TAU, 16).map(([x, z]) => [x, 0.1 + k * 0.055, z - 0.02]), 0.004, 2));
	return parts;
});

/** Ağaç: gövdeden dala, daldan sürgüne ayrılır; uçlarında yapraklar. Her tohumda başkadır. */
export const tree = assemble((random) => {
	const parts = [];
	const grow = (from, way, long, thick, level) => {
		const mid = [0, 1, 2].map((k) => from[k] + way[k] * long * 0.5 + (random() - 0.5) * long * 0.14);
		const to = [0, 1, 2].map((k) => from[k] + way[k] * long);
		parts.push(tube([from, mid, to], (t) => thick * (1 - 0.35 * t), level === 0 ? 2.2 : 1.1 + level * 0.2));
		if (level === 6) {
			parts.push({ area: 0.013, at(rnd) {
				const up = rnd() * 2 - 1;
				const a = rnd() * TAU;
				const r = 0.1 * Math.cbrt(rnd());
				const flat = Math.sqrt(1 - up * up);
				return [to[0] + Math.cos(a) * flat * r, to[1] + up * r * 0.7, to[2] + Math.sin(a) * flat * r];
			} });
			return;
		}
		const forks = level === 0 ? 4 : random() < 0.35 ? 3 : 2;
		const start = random() * TAU;
		for (let k = 0; k < forks; k++) {
			const a = start + (k / forks) * TAU + (random() - 0.5) * 0.6;
			const open = 0.42 + random() * 0.4;
			// Dal yana açılır ama ışığa, yukarı döner.
			const next = [way[0] + Math.cos(a) * open, way[1] - 0.08, way[2] + Math.sin(a) * open];
			const size = Math.hypot(...next);
			grow(to, next.map((v) => v / size), long * (0.7 + random() * 0.14), thick * 0.64, level + 1);
		}
	};
	grow([0, 1.05, 0], [0, -1, 0], 0.5, 0.085, 0);
	for (let k = 0; k < 7; k++) {
		const a = (k / 7) * TAU + random() * 0.5;
		const far = 0.22 + random() * 0.16;
		parts.push(tube([[0, 0.93, 0], [Math.cos(a) * 0.1, 1.04, Math.sin(a) * 0.1], [Math.cos(a) * far, 1.1, Math.sin(a) * far]], (t) => 0.045 * (1 - 0.8 * t), 1.2));
	}
	return parts;
});

/** SVG yolunu köşelere çevirir. Yalnızca büyük harfli M L H V C Z. */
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
		if (!'MLHV'.includes(command)) throw new Error(`FParticles: yolda desteklenmeyen komut: ${command}`);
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

/** Nokta, köşeleri verilen alanın içinde mi? */
function within(loops, x, y) {
	let inside = false;
	for (const loop of loops) {
		for (let k = 0, j = loop.length - 1; k < loop.length; j = k++) {
			const a = loop[k];
			const b = loop[j];
			if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
		}
	}
	return inside;
}

/** SVG yolundan (bir logo gibi): içi dolu, biraz kalın. size: geniş yanının yarısı. */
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
	const out = new Float32Array(count * 3);
	for (let i = 0; i < count; ) {
		const x = left + random() * wide;
		const y = top + random() * tall;
		if (!within(loops, x, y)) continue;
		out.set([(x - left - wide / 2) * scale, (y - top - tall / 2) * scale, (random() - 0.5) * 0.1], i * 3);
		i++;
	}
	return out;
};

/** frknuys logosu. Kaynağı: frknuys.com/static/logo.svg. */
export const logo = fromPath(
	'M70 30H230L213 88H200C203 62 194 44 176 44H172.8L155.4 102H204L199.8 116H151.2L141 150C128 193.3 103 216 62 216C30.5 216 5 190.5 5 159C5 127.5 30.5 102 62 102H83.4L79.2 116H62C38.3 116 19 135.3 19 159C19 170.4 23.5 181.3 31.6 189.4C45 202.8 66 200 73.5 175L112.8 44H65.8Z',
	0.98,
);

/** Resimden: yeşil kanal yoğunluktur, çok olan yere çok parçacık gider. */
export const fromPixels = ({ data, width, height }, size = 1) => (random, count) => {
	const sums = new Float64Array(width * height);
	let total = 0;
	for (let i = 0; i < sums.length; i++) sums[i] = total += data[i * 4 + 1];
	if (!total) throw new Error('FParticles: resim boş (yeşil kanal yoğunluktur)');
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

/** Yazıdan: kenarlar yoğun, içi seyrek. */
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
