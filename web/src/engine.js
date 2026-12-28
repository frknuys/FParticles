/**
 * FParticles motoru: yalnızca hesap yapar. DOM, WebGL, saat ve Math.random bilmez;
 * bu yüzden aynı mantık başka bir dile (C / Swift) olduğu gibi taşınabilir.
 *
 * Birim: 1 = şeklin yarı boyu. Merkez (0, 0), x sağa, y AŞAĞI, z göze doğru.
 *
 * Her karede iki iş yapılır:
 *   act   : bütün parçacıklar hareket eder. Düz aritmetik, trigonometri yok.
 *   think : parçacıkların küçük bir dilimi karar verir (parçacık başına ~8 kez/sn).
 * Her parçacığın tek bir değeri vardır: sıcaklığı. Rengi odur, aklı da ondan gelir:
 * ne kadar sıcaksa o kadar akıllı (inverse açıksa ne kadar soğuksa). Aklı az olan
 * dalgındır: dolaşır, geç kalır, yolunu uzatır.
 *
 * Rüzgar ve kalabalık kaba bir ızgaraya yazılır. Parçacık sadece kendi hücresini
 * okur; bu yüzden karenin maliyeti hep aynıdır.
 */

export const HOME = 0; // şekildeki yerine git / yerinde dur
export const ROAM = 1; // sıkıldı, dolaşıyor
export const FOLLOW = 2; // kalabalığın akışına kapıldı
export const MODES = 3;

/** Sıcaklığın, dolayısıyla rengin ve aklın katsayıları. setTuning ile değişir. */
export const TUNING = {
	density: 0.6, // kalabalık yerin ısısı
	contrast: 1.5, // kalabalıkla ısının eğrisi: büyüdükçe yalnız en kalabalık yer ısınır
	detail: 0, // kalabalık ne kadar yakından ölçülür: 0 geniş, 1 dar (kenarlar da soğur)
	nature: 0.2, // komşu parçacıklar arasındaki doğuştan ısı farkı
	speed: 0.8, // hareketin ısısı
	cooling: 0.65, // yerinden uzaklaşanın soğuması, 0..1
	limit: 2.2, // şekil değişirken en yüksek hız, birim/sn (1 birim = şeklin yarısı)
	rest: 0.12, // şekil dururken en yüksek hız; ikisinin arası yumuşak geçer
	swirl: 0, // geçişte yola girdap katar: 0 dosdoğru, büyüdükçe kavisli
	wave: 0.06, // şeklin üstünde gezen renk dalgası; 0 kapatır
	dullest: 0, // en dalgın parçacığın aklı, 0..1
	smartest: 0.9, // en akıllı parçacığın aklı, 0..1
	curve: 3, // aklın üstel artışı: 0 düz çizgi, büyüdükçe akıl daha geç gelir
};

const TAU = Math.PI * 2;
const COLS = 64;
const ROWS = 40;
const CELLS = COLS * ROWS;
const THINKS = 8; // parçacık başına saniyedeki karar sayısı
const FAST = 2.6; // skalanın en sıcak ucuna denk gelen hız, birim/sn
const TRIP = 2; // geçişin hızlı kısmı, sn; sonra herkes yavaşlar
const CALM = 0.002; // rüzgar bunun altında gözle görülmez, hesaplanmaz
const SPAN = 1.6; // sıralamada kullanılan alanın yarısı

const clamp = (v, low, high) => (v < low ? low : v > high ? high : v);

/** Tohumlu rastgele sayı (mulberry32): aynı tohum, aynı sürü. */
export function randomizer(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function spread(n) {
	n = (n | (n << 4)) & 0x0f0f;
	n = (n | (n << 2)) & 0x3333;
	return (n | (n << 1)) & 0x5555;
}

/** Noktaları uzayda komşu olanlar yan yana gelecek şekilde sıralar (Morton). O(n). */
function neighbours(points, count, stride) {
	const keys = new Uint16Array(count);
	const starts = new Uint32Array(65537);
	for (let i = 0; i < count; i++) {
		const x = clamp(((points[i * stride] / SPAN) * 0.5 + 0.5) * 255, 0, 255) | 0;
		const y = clamp(((points[i * stride + 1] / SPAN) * 0.5 + 0.5) * 255, 0, 255) | 0;
		keys[i] = spread(x) | (spread(y) << 1);
		starts[keys[i] + 1]++;
	}
	for (let k = 0; k < 65536; k++) starts[k + 1] += starts[k];
	const order = new Uint32Array(count);
	for (let i = 0; i < count; i++) order[starts[keys[i]]++] = i;
	return order;
}

/**
 * Şeklin doğal sıcaklığı, nokta başına 0..1: içi ve kalabalık yeri sıcak, kenarı,
 * ucu ve seyrek yeri soğuk. Yoğunluk küplerde sayılır, komşulara yayılır, sonra
 * sıralamaya çevrilir: termal kameranın otomatik kazancı gibi, her şekil skalanın
 * tamamını kullanır.
 */
function warmth(points, count, N) {
	const toCell = (v) => clamp((v / SPAN) * 0.5 + 0.5, 0, 1) * (N - 1.01);
	let grid = new Float32Array(N * N * N);
	const steps = [1, N, N * N];
	const spots = (i, visit) => {
		const x = toCell(points[i * 3]);
		const y = toCell(points[i * 3 + 1]);
		const z = toCell(points[i * 3 + 2]);
		const at = (x | 0) + (y | 0) * N + (z | 0) * N * N;
		// Sekiz komşu küpe pay edilir ki küplerin sınırı görünmesin.
		for (let k = 0; k < 8; k++) {
			const wx = k & 1 ? x % 1 : 1 - (x % 1);
			const wy = k & 2 ? y % 1 : 1 - (y % 1);
			const wz = k & 4 ? z % 1 : 1 - (z % 1);
			visit(at + (k & 1) + ((k >> 1) & 1) * N + (k >> 2) * N * N, wx * wy * wz);
		}
	};
	for (let i = 0; i < count; i++) spots(i, (at, w) => { grid[at] += w; });
	for (let pass = 0; pass < 6; pass++) {
		const step = steps[pass % 3];
		const next = new Float32Array(grid.length);
		for (let k = 0; k < grid.length; k++) next[k] = ((grid[k - step] ?? 0) + 2 * grid[k] + (grid[k + step] ?? 0)) / 4;
		grid = next;
	}
	const dense = new Float32Array(count);
	for (let i = 0; i < count; i++) {
		let sum = 0;
		spots(i, (at, w) => { sum += grid[at] * w; });
		dense[i] = sum;
	}
	const sorted = dense.slice().sort();
	for (let i = 0; i < count; i++) {
		let low = 0;
		let high = count - 1;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (sorted[middle] < dense[i]) low = middle + 1;
			else high = middle;
		}
		dense[i] = low / count;
	}
	return dense;
}

/**
 * Her yerin, şeklin dışındaki en yakın noktaya uzaklığı (x, y, z). Dış boşluk köşeden
 * doldurularak bulunur; içi boş bir şeklin içi aura sayılmaz. Yassı şekilde yalnızca
 * yanlara bakılır: önü ve arkası, şeklin üstünde görünürdü.
 */
function auraOf(points, count) {
	let near = Infinity;
	let far = -Infinity;
	for (let i = 0; i < count; i++) {
		near = Math.min(near, points[i * 3 + 2]);
		far = Math.max(far, points[i * 3 + 2]);
	}
	const flat = far - near < 0.4;
	const N = flat ? 112 : 48;
	const DEPTH = flat ? 1 : N;
	const cell = (2 * SPAN) / N;
	const toCell = (v) => clamp((v + SPAN) / cell, 1, N - 2) | 0;
	const at = new Uint32Array(count);
	const crowd = new Float32Array(N * N * DEPTH);
	let used = 0;
	for (let i = 0; i < count; i++) {
		at[i] = toCell(points[i * 3]) + toCell(points[i * 3 + 1]) * N + (flat ? 0 : toCell(points[i * 3 + 2]) * N * N);
		if (crowd[at[i]]++ === 0) used++;
	}
	const full = (0.2 * count) / used; // seyrek tozlar şeklin sınırı sayılmaz
	const steps = flat ? [1, -1, N, -N] : [1, -1, N, -N, N * N, -N * N];
	const edge = (v) => v < 1 || v > N - 2;
	const inside = (k) => !edge(k % N) && !edge(((k / N) | 0) % N) && (flat || !edge((k / N / N) | 0));

	// Dış boşluk: köşeden başlayıp şekle çarpana kadar yayılır. Çarptığı yer kabuktur.
	const outside = new Uint8Array(crowd.length);
	const from = new Int32Array(crowd.length).fill(-1);
	const shell = [];
	const queue = [1 + N + (flat ? 0 : N * N)];
	outside[queue[0]] = 1;
	for (let q = 0; q < queue.length; q++) {
		const here = queue[q];
		for (const step of steps) {
			const k = here + step;
			if (!inside(k) || outside[k]) continue;
			if (crowd[k] <= full) {
				outside[k] = 1;
				queue.push(k);
			} else if (from[here] < 0) {
				from[here] = here;
				shell.push(here);
			}
		}
	}

	// Kabuktan yayıl: her hücre en yakın kabuk hücresini öğrenir, daha yakını çıkarsa düzeltir.
	const apart = (a, b) => {
		const x = (a % N) - (b % N);
		const y = (((a / N) | 0) % N) - (((b / N) | 0) % N);
		const z = ((a / N / N) | 0) - ((b / N / N) | 0);
		return x * x + y * y + z * z;
	};
	for (let q = 0; q < shell.length; q++) {
		const source = from[shell[q]];
		for (const step of steps) {
			const k = shell[q] + step;
			if (!inside(k) || (from[k] >= 0 && apart(k, from[k]) <= apart(k, source))) continue;
			from[k] = source;
			shell.push(k);
		}
	}

	const aura = new Float32Array(count * 3);
	const middle = (k) => (k + 0.5) * cell - SPAN;
	for (let i = 0; i < count; i++) {
		const k = from[at[i]];
		if (k < 0) continue;
		aura[i * 3] = middle(k % N) - points[i * 3];
		aura[i * 3 + 1] = middle(((k / N) | 0) % N) - points[i * 3 + 1];
		if (!flat) aura[i * 3 + 2] = middle((k / N / N) | 0) - points[i * 3 + 2];
	}
	return aura;
}

export class Engine {
	constructor({ count = 96000, seed = 1 } = {}) {
		this.count = count;
		/** İşlenen parçacık sayısı. Azaltılınca şekil bozulmaz, sadece seyrelir. */
		this.active = count;
		this.time = 0;
		this.random = randomizer(seed);
		/** false: sıcak olan akıllı. true: soğuk olan akıllı. Renk değişmez. */
		this.inverse = false;
		this.tuning = {};
		this.setTuning(TUNING);

		/** ÇIKTI: her parçacık için x, y, z, sıcaklık (0..1). Çizen taraf yalnızca bunu okur. */
		this.out = new Float32Array(count * 4);
		/** Her parçacığın o anki kararı (HOME, ROAM, ...). */
		this.mode = new Uint8Array(count);

		this.velocity = new Float32Array(count * 3);
		this.home = new Float32Array(count * 3);
		this.spin = new Float32Array(count); // yerinin z ekseni çevresinde dönüşü, radyan/sn
		this.offset = new Float32Array(count * 3); // yerinden ne kadar uzağı hedefliyor
		this.drive = new Float32Array(count * 4); // çekim, sönüm, erişim, hafiflik

		// Karakter: doğuştan gelir, değişmez.
		this.nature = new Float32Array(count); // yaradılıştan sıcak ya da soğuk olma
		this.nerve = new Float32Array(count); // dolaşırken öne ya da arkaya gitme
		this.interest = new Float32Array(count); // merak: ne kadar uzağa dolaşır
		this.social = new Float32Array(count); // sürüye uyma
		this.soft = new Float32Array(count * 2); // çizginin etrafındaki kişisel kayma

		// Yaşadıkça değişenler.
		this.boredom = new Float32Array(count);

		// Bekleyen şekil: herkes kendi zamanında fark eder.
		this.pending = new Int32Array(count).fill(-1);
		this.depart = new Float32Array(count);
		this.goal = null;

		// Sıcaklık: yerinin doğal sıcaklığı ve hareketsizken varacağı değer (0..1).
		// O anki sıcaklık out'un dördüncü sayısıdır.
		this.warm = new Float32Array(count).fill(0.1); // yerinin kalabalığı, geniş ölçüyle
		this.rooted = new Float32Array(count).fill(0.5); // yerinden hiç ayrılmasa sıcaklığı
		this.aura = new Float32Array(count * 3); // yerinden şeklin en yakın dışına giden yol
		this.edge = new Float32Array(count).fill(0.1); // dar ölçüyle: ince çizgi ve kenarlar ayrışır
		this.heat = new Float32Array(count).fill(0.1);

		this.air = new Float32Array(CELLS * 2); // rüzgar x, y
		this.crowd = new Float32Array(CELLS * 3); // ortalama hız x, y, ağırlık
		this.storm = 0;
		this.pace = 0; // 0: şekil duruyor, 1: şekil değişiyor; arada yumuşak kayar
		this.changed = -Infinity; // son şekil değişikliğinin zamanı
		this.sway = new Array(8).fill(0); // dönüşümün saniyedeki değişimi: şeklin kendi hareketi
		this.turn = { yaw: 0, pitch: 0, scale: 1 };
		this.cursor = 0;
		this.quota = 0;

		this.setBounds(2.6, 1.6);
		this.#born();
	}

	#born() {
		const { random, out, home, nature, soft } = this;
		for (let i = 0; i < this.count; i++) {
			nature[i] = random();
			this.nerve[i] = random();
			this.interest[i] = random();
			this.social[i] = random();
			this.boredom[i] = random();
			const a = random() * TAU;
			const r = Math.sqrt(-2 * Math.log(1 - random() * 0.99)) * 0.0065 * (0.4 + 1.2 * random());
			soft[i * 2] = Math.cos(a) * r;
			soft[i * 2 + 1] = Math.sin(a) * r;
			this.#dust(out, i * 4);
			for (let k = 0; k < 3; k++) home[i * 3 + k] = out[i * 4 + k];
			out[i * 4 + 3] = 0.1;
			this.drive.set([16, 7, 0.7, 4 + 8 * random()], i * 4);
		}
	}

	/** Ekrana dağılmış toz: şekilsiz hal. */
	#dust(to, at) {
		const { random } = this;
		to[at] = (random() * 2 - 1) * this.halfWidth * 1.1;
		to[at + 1] = (random() * 2 - 1) * this.halfHeight * 1.1;
		to[at + 2] = random() * 2.4 - 1.2;
	}

	/** Görünen alanın yarı eni ve yarı boyu. */
	setBounds(halfWidth, halfHeight) {
		this.halfWidth = halfWidth;
		this.halfHeight = halfHeight;
		this.toCol = (COLS - 1.01) / (halfWidth * 2.4);
		this.toRow = (ROWS - 1.01) / (halfHeight * 2.4);
	}

	/** Katsayıların bir kısmını ya da hepsini değiştir (bkz. TUNING). */
	setTuning(tuning) {
		Object.assign(this.tuning, tuning);
		// Akıl eğrisinin paydası: her parçacıkta yeniden hesaplanmasın.
		this.bend = this.tuning.curve > 0.01 ? Math.expm1(this.tuning.curve) : 0;
	}

	/**
	 * Parçacığın aklı, dullest..smartest. Sıcaklıkla (inverse açıksa soğuklukla) üstel
	 * artar: uzun süre düşük kalır, uca yaklaştıkça hızlanır.
	 */
	#wit(i, heat = this.out[i * 4 + 3]) {
		const { dullest, smartest, curve } = this.tuning;
		const share = this.inverse ? 1 - heat : heat;
		return dullest + (smartest - dullest) * (this.bend > 0 ? Math.expm1(curve * share) / this.bend : share);
	}

	/**
	 * Başıboşluk aklın tersidir: en akıllı hiç kaçmaz, akılsızlaştıkça yerini bırakıp
	 * auraya kaçma payı artar. Kimin önce kaçacağını doğuştan huyu belirler. Yerindeki
	 * sıcaklığına bakılır: uzaktaki soğuk sayılsaydı kaçan bir daha dönemezdi.
	 */
	#strays(i) {
		// Kaçma payı en çok 0.27'dir: huyu bunun üstünde olanın aklına bakmaya gerek yok.
		if (this.nature[i] >= 0.27) return false;
		const folly = 1 - this.#wit(i, this.rooted[i]);
		return this.nature[i] < 0.27 * folly ** 0.7;
	}

	setTransform(yaw, pitch, scale = 1) {
		this.turn.yaw = yaw;
		this.turn.pitch = pitch;
		this.turn.scale = scale;
	}

	/**
	 * Noktaları (x, y, z) bir kez hazırlar; sonra her geçiş ucuzdur.
	 * spin (isteğe bağlı): her noktanın kendi dönüş hızı, saat yönünde radyan/sn.
	 */
	prepare(points, spin) {
		const total = (points.length / 3) | 0;
		const full = new Float32Array(this.count * 3);
		const turns = new Float32Array(this.count);
		for (let i = 0; i < this.count; i++) {
			const from = total === this.count ? i : (this.random() * total) | 0;
			for (let k = 0; k < 3; k++) full[i * 3 + k] = points[from * 3 + k];
			if (spin) turns[i] = spin[from];
		}
		return { points: full, spin: turns, warm: warmth(full, this.count, 40), edge: warmth(full, this.count, 72), aura: auraOf(full, this.count), order: neighbours(full, this.count, 3) };
	}

	/**
	 * Yeni şekle geç. Akıllılar kendine yakın yeri seçer; ötekiler yerleri kendi
	 * aralarında karıştırır, bu yüzden uzun ve gereksiz yollara çıkarlar.
	 */
	morph(shape) {
		const { count, active, out, pending, depart, random, time } = this;
		const mine = neighbours(out, count, 4);
		// Yaşayanlar ve başıboşlar yerlere eşit aralıkla dağılır. Yoksa yan yana duranlar yan
		// yana yer alır, boş bıraktıkları yerler şekilde gedik, dışarıda öbek olurdu.
		const loose = (i) => this.#strays(i);
		const steady = mine.filter((i) => i < active && !loose(i));
		const strays = mine.filter((i) => i < active && loose(i));
		const asleep = mine.filter((i) => i >= active);
		const turn = (k, share, all) => Math.floor(((k + 1) * share) / all) > Math.floor((k * share) / all);
		let living = 0;
		let away = 0;
		const lost = [];
		for (let k = 0; k < count; k++) {
			let i;
			if (!turn(k, active, count)) i = asleep[k - living];
			else if (turn(living++, strays.length, active)) i = strays[away++];
			else i = steady[living - 1 - away];
			pending[i] = shape.order[k];
			const wit = this.#wit(i);
			if (wit < 0.3) lost.push(i);
			// Aklı az olan geç fark eder.
			depart[i] = time + random() * (0.35 + 1.3 * (1 - wit) ** 2);
		}
		for (let k = lost.length - 1; k > 0; k--) {
			const j = (random() * (k + 1)) | 0;
			const swap = pending[lost[k]];
			pending[lost[k]] = pending[lost[j]];
			pending[lost[j]] = swap;
		}
		this.goal = shape.points;
		this.goalSpin = shape.spin;
		this.goalWarm = shape.warm;
		this.goalEdge = shape.edge;
		this.goalAura = shape.aura;
		this.goalTime = time;
		this.changed = time;
		this.storm = 1;
	}

	/** Şekli bırak, toz ol. */
	scatter() {
		const dust = new Float32Array(this.count * 3);
		for (let i = 0; i < this.count; i++) {
			this.#dust(dust, i * 3);
			this.pending[i] = i;
			this.depart[i] = this.time + this.random() * (0.2 + 1.2 * this.#wit(i));
		}
		this.goal = dust;
		this.goalSpin = null;
		this.goalWarm = null;
		this.goalEdge = null;
		this.goalAura = null;
		this.changed = this.time;
		this.storm = 1;
	}

	step(dt) {
		dt = clamp(dt, 0, 1 / 30);
		if (dt === 0) return;
		this.time += dt;
		this.#weather(dt);
		this.#hurry(dt);
		const before = this.matrix;
		this.matrix = this.#matrix();
		const sway = this.matrix.map((m, k) => (before ? (m - before[k]) / dt : 0));
		// Duruş birden değiştiyse bu dönüş değil sıçramadır; hız sayılmaz.
		this.sway = sway.some((s) => Math.abs(s) > 3) ? sway.fill(0) : sway;
		this.quota += this.active * THINKS * dt;
		let turns = Math.min(this.quota | 0, this.active);
		this.quota -= turns;
		while (turns-- > 0) {
			if (this.cursor >= this.active) this.cursor = 0;
			this.#think(this.cursor++);
		}
		this.#act(dt);
	}

	/**
	 * O anki hız sınırı: şekil değişirken limit, dururken rest. Çabuk hızlanır, ağır
	 * yavaşlar; geçişin ortasında yeni şekil gelirse kaldığı yerden devam eder.
	 */
	#hurry(dt) {
		const { tuning } = this;
		const moving = this.time - this.changed < TRIP;
		this.pace += ((moving ? 1 : 0) - this.pace) * (1 - Math.exp(-dt * (moving ? 7 : 1.6)));
		const ease = this.pace * this.pace * (3 - 2 * this.pace);
		const rest = Math.min(tuning.rest, tuning.limit);
		this.cap = rest + (tuning.limit - rest) * ease;
	}

	/** Hareketi atla: herkes yerine otursun (prefers-reduced-motion için). */
	settle() {
		for (let i = 0; i < this.count; i++) {
			if (this.pending[i] >= 0) this.#adopt(i);
			this.mode[i] = HOME;
			for (let k = 0; k < 3; k++) {
				this.velocity[i * 3 + k] = 0;
				this.offset[i * 3 + k] = k < 2 ? this.soft[i * 2 + k] : 0;
			}
		}
		const [m0, m2, m3, m4, m5, m6, m7, m8] = this.#matrix();
		const { out, home, offset } = this;
		for (let i = 0; i < this.count; i++) {
			const p = i * 4;
			const [x, y, z] = home.subarray(i * 3, i * 3 + 3);
			out[p] = m0 * x + m2 * z + offset[i * 3];
			out[p + 1] = m3 * x + m4 * y + m5 * z + offset[i * 3 + 1];
			out[p + 2] = m6 * x + m7 * y + m8 * z;
			out[p + 3] = this.#temperature(i, 0);
		}
	}

	/** Dönme (önce y, sonra x ekseni) ve ölçek; m1 hep 0 olduğundan yoktur. */
	#matrix() {
		const { yaw, pitch, scale } = this.turn;
		const cy = Math.cos(yaw) * scale;
		const sy = Math.sin(yaw) * scale;
		const cp = Math.cos(pitch);
		const sp = Math.sin(pitch);
		return [cy, -sy, -sp * sy, cp * scale, -sp * cy, cp * sy, sp * scale, cp * cy];
	}

	/** Izgara: rüzgar eser, kalabalığın izi söner. */
	#weather(dt) {
		const { air, crowd, time } = this;
		this.storm *= Math.exp(-dt * 0.9);
		const forget = Math.exp(-dt * 5);
		// Yalnızca şekil değişirken eser; duran şekli dalgalandırmaz.
		const wind = 0.5 * this.storm;
		for (let k = 0; k < crowd.length; k++) crowd[k] *= forget;
		if (this.storm <= CALM) return;
		for (let r = 0; r < ROWS; r++) {
			const y = r / this.toRow - this.halfHeight * 1.2;
			const a = Math.sin(y * 2.3 + time * 0.31);
			const b = Math.cos(y * 1.7 - time * 0.23);
			for (let c = 0; c < COLS; c++) {
				const x = c / this.toCol - this.halfWidth * 1.2;
				const k = r * COLS + c;
				air[k * 2] = wind * (a + 0.6 * Math.sin(y * 5.1 + x * 1.3 - time * 0.5));
				air[k * 2 + 1] = wind * (b * Math.sin(x * 2.1 + time * 0.27) + 0.6 * Math.cos(x * 4.7 - time * 0.4));
			}
		}
	}

	/** Beklenen şekildeki yerini benimse. */
	#adopt(i) {
		const from = this.pending[i] * 3;
		for (let k = 0; k < 3; k++) {
			this.home[i * 3 + k] = this.goal[from + k];
			this.aura[i * 3 + k] = this.goalAura ? this.goalAura[from + k] : 0;
		}
		this.warm[i] = this.goalWarm ? this.goalWarm[this.pending[i]] : 0.1;
		this.edge[i] = this.goalEdge ? this.goalEdge[this.pending[i]] : 0.1;
		const w = this.goalSpin ? this.goalSpin[this.pending[i]] : 0;
		this.spin[i] = w;
		if (w !== 0) {
			// Geç gelen de dönüşü ortak saatten yakalar; yoksa dönen çizgiler dağılırdı.
			const a = w * (this.time - this.goalTime);
			const x = this.home[i * 3];
			const y = this.home[i * 3 + 1];
			this.home[i * 3] = x * Math.cos(a) - y * Math.sin(a);
			this.home[i * 3 + 1] = x * Math.sin(a) + y * Math.cos(a);
			const ax = this.aura[i * 3];
			const ay = this.aura[i * 3 + 1];
			this.aura[i * 3] = ax * Math.cos(a) - ay * Math.sin(a);
			this.aura[i * 3 + 1] = ax * Math.sin(a) + ay * Math.cos(a);
		}
		this.pending[i] = -1;
	}

	/**
	 * Parçacığın sıcaklığı, 0..1. Yerinin doğal sıcaklığının üstünde yavaş dalgalar
	 * dolaşır, merkezden dışa nabız gibi bir ısı yayılır, yerinden uzaklaşan soğur.
	 * Hareketin ısısını act ekler.
	 */
	#temperature(i, away) {
		const { home, time } = this;
		const x = home[i * 3];
		const y = home[i * 3 + 1];
		const z = home[i * 3 + 2];
		const { density, contrast, detail, nature, cooling, wave } = this.tuning;
		const drift = Math.sin(x * 2.7 + z * 1.9 + time * 0.55) * Math.sin(y * 2.3 - z * 1.4 - time * 0.43 + 1);
		const pulse = Math.sin(Math.sqrt(x * x + y * y + z * z) * 5 - time * 1.7);
		const own = (this.nature[i] - 0.5) * nature;
		const body = 0.13 + density * (this.warm[i] + (this.edge[i] - this.warm[i]) * detail) ** contrast + wave * (drift + 0.35 * pulse) + own;
		this.rooted[i] = clamp(body, 0.05, 1);
		return clamp(body * (1 - cooling * Math.min(1, away / 0.7)), 0.05, 1);
	}

	/**
	 * Bir parçacığın kararı. Çevresini algılar, her seçeneğe karakterine göre puan
	 * verir ve en yükseğini yapar. Aklı az olanın puanlarına gürültü karışır:
	 * yanlış karar verir, dalar gider, yolunu uzatır.
	 */
	#think(i) {
		const { random, out, velocity, home, offset, drive, crowd, time } = this;
		const p = i * 4;
		const v = i * 3;
		const wit = this.#wit(i);
		const folly = 1 - wit;
		const x = out[p];
		const y = out[p + 1];

		if (this.pending[i] >= 0 && time >= this.depart[i]) {
			this.#adopt(i);
			this.boredom[i] = 0;
			// Yola çıkış savrulması: yön kişisel + yüksekliğe bağlı, komşular akıntı olur.
			const way = this.social[i] * TAU * (0.35 + 0.65 * folly) + y * 2;
			const kick = 0.5 + 1.6 * random() * (0.4 + folly);
			velocity[v] += Math.cos(way) * kick;
			velocity[v + 1] += Math.sin(way) * kick;
			velocity[v + 2] += (random() - 0.5) * 2 * kick;
		}

		// Yerinin şu anki (dönmüş) konumu.
		const m = this.matrix;
		const atX = m[0] * home[v] + m[1] * home[v + 2];
		const atY = m[2] * home[v] + m[3] * home[v + 1] + m[4] * home[v + 2];

		// Algı.
		const col = clamp((x + this.halfWidth * 1.2) * this.toCol, 0, COLS - 1) | 0;
		const row = clamp((y + this.halfHeight * 1.2) * this.toRow, 0, ROWS - 1) | 0;
		const cell = (row * COLS + col) * 3;
		const away = Math.sqrt((atX - x) * (atX - x) + (atY - y) * (atY - y));
		crowd[cell] += velocity[v];
		crowd[cell + 1] += velocity[v + 1];
		crowd[cell + 2] += 1;
		const others = crowd[cell + 2];
		const flowX = crowd[cell] / others;
		const flowY = crowd[cell + 1] / others;
		const flow = Math.min(1, Math.sqrt(flowX * flowX + flowY * flowY));

		// Bölgenin huyu: şeklin bazı yerleri dolu, bazı yerleri dağınık durur.
		const patch = 0.5 + 0.5 * Math.sin(x * 3.1 + time * 0.17) * Math.sin(y * 2.7 - time * 0.13 + 1);
		const roaming = this.mode[i] === ROAM;
		let boredom = this.boredom[i] + (roaming ? -0.012 - 0.03 * wit : 0.008 + 0.04 * folly * patch);
		boredom = clamp(boredom, 0, 1);
		this.boredom[i] = boredom;

		// Karar.
		const noise = 0.5 * folly;
		let mode = HOME;
		let best = 0.62 + 0.6 * wit + random() * noise;
		let score = boredom * (0.3 + 0.7 * patch + 1.1 * folly) + (roaming ? 0.3 : 0) + random() * noise;
		if (score > best) { best = score; mode = ROAM; }
		score = away > 0.2 ? flow * this.social[i] * (0.7 + 0.8 * folly) : 0;
		if (score > best) mode = FOLLOW;
		const stray = this.#strays(i);
		if (stray) mode = ROAM;
		this.mode[i] = mode;

		// Uygulama: yalnızca hedef ve motor ayarı yazılır, hareketi act yapar.
		const loose = 3 + 11 * this.pace; // başıboşun çekimi: geçişte o da acele eder
		let pull = 14 + 16 * wit;
		let calm = 0.65 + 0.35 * wit; // 1: tam yerinde durur, altı: taşar, geri döner
		let reach = 0.5 + 0.5 * wit;
		let ox = this.soft[i * 2];
		let oy = this.soft[i * 2 + 1];
		let oz = 0;
		if (stray) {
			// Aura: şeklin hemen dışı. Kenar boyunca salınır, yaklaşıp uzaklaşır; çoğu yakın kalır.
			const ax = this.aura[v];
			const ay = this.aura[v + 1];
			const az = this.aura[v + 2];
			const long = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
			// Kenardan yelpaze gibi açılır ki sivri köşelerin çevresi de dolsun.
			const fan = (this.social[i] - 0.5) * 2.2;
			const gone = (0.25 * this.interest[i] ** 2 * (0.8 + 0.2 * Math.sin(time * 0.6 + fan * 9))) / long;
			const sway = (0.06 * Math.sin(time * (0.2 + 0.3 * this.nerve[i]) + this.nerve[i] * 40)) / long;
			const ahead = gone * Math.cos(fan);
			const aside = gone * Math.sin(fan) + sway;
			const lx = ax * (1 + ahead) - ay * aside;
			const ly = ay * (1 + ahead) + ax * aside;
			const lz = az * (1 + ahead) + (this.nerve[i] - 0.5) * gone * long;
			ox += m[0] * lx + m[1] * lz;
			oy += m[2] * lx + m[3] * ly + m[4] * lz;
			oz = m[5] * lx + m[6] * ly + m[7] * lz;
			pull = loose;
			calm = 1;
		} else if (mode === ROAM) {
			const a = this.social[i] * TAU + y * 2 + time * (0.1 + 0.3 * folly);
			const far = 0.03 + 1.2 * this.interest[i] ** 2.5 * (0.35 + 0.65 * folly);
			ox += Math.cos(a) * far;
			oy += Math.sin(a) * far;
			oz = (this.nerve[i] - 0.5) * 0.9;
			pull = loose;
			calm = 1;
		} else if (mode === FOLLOW) {
			ox = (x - atX) * 0.6 + flowX * 0.35;
			oy = (y - atY) * 0.6 + flowY * 0.35;
			pull = 8;
		}
		offset[v] = ox;
		offset[v + 1] = oy;
		offset[v + 2] = oz;
		drive[p] = pull;
		drive[p + 1] = 2 * Math.sqrt(pull) * calm;
		drive[p + 2] = reach;
		this.heat[i] = this.#temperature(i, away);
	}

	/** Herkes hareket eder. Sıcak döngü: parçacık başına maliyet sabit. */
	#act(dt) {
		const { out, velocity, home, aura, spin, heat, offset, drive, air, active, toCol, toRow } = this;
		const left = this.halfWidth * 1.2;
		const top = this.halfHeight * 1.2;
		const [m0, m2, m3, m4, m5, m6, m7, m8] = this.matrix;
		const gain = this.tuning.speed;
		const limit = this.cap;
		const most = limit * limit;
		const [s0, s2, s3, s4, s5, s6, s7, s8] = this.sway;
		const swirl = this.tuning.swirl * this.pace;
		const windy = this.storm > CALM;
		const swaying = this.sway.some((s) => s !== 0);
		const warm = 1 - Math.exp(-dt * 10);
		const cool = 1 - Math.exp(-dt * 2.5); // hızla ısınır, yavaş soğur
		for (let i = 0, p = 0, v = 0; i < active; i++, p += 4, v += 3) {
			const x = out[p];
			const y = out[p + 1];
			const z = out[p + 2];
			let hx = home[v];
			let hy = home[v + 1];
			const hz = home[v + 2];
			// Dönen yer: parçacık yerinin hızını da bilir, yoksa hep geride kalırdı.
			const w = spin[i];
			let alongX = 0;
			let alongY = 0;
			let inX = 0;
			let inY = 0;
			if (w !== 0) {
				hx -= hy * w * dt;
				hy += hx * w * dt;
				home[v] = hx;
				home[v + 1] = hy;
				aura[v] -= aura[v + 1] * w * dt;
				aura[v + 1] += aura[v] * w * dt;
				alongX = -m0 * hy * w;
				alongY = (m4 * hx - m3 * hy) * w;
				// Merkezcil ivme: bu olmadan herkes farklı miktarda dışa savrulur.
				inX = -m0 * hx * w * w;
				inY = -(m3 * hx + m4 * hy) * w * w;
			}

			// Havayı oku (iki yönlü ara değer: ızgara gözükmesin). Rüzgar dindiyse okunmaz.
			let windX = 0;
			let windY = 0;
			if (windy) {
				let gx = (x + left) * toCol;
				let gy = (y + top) * toRow;
				gx = gx < 0 ? 0 : gx > COLS - 1.01 ? COLS - 1.01 : gx;
				gy = gy < 0 ? 0 : gy > ROWS - 1.01 ? ROWS - 1.01 : gy;
				const c = gx | 0;
				const r = gy | 0;
				const fx = gx - c;
				const fy = gy - r;
				const k = (r * COLS + c) * 2;
				const w11 = fx * fy;
				const w10 = fx - w11;
				const w01 = fy - w11;
				const w00 = 1 - fx - w01;
				const d = k + COLS * 2;
				windX = air[k] * w00 + air[k + 2] * w10 + air[d] * w01 + air[d + 2] * w11;
				windY = air[k + 1] * w00 + air[k + 3] * w10 + air[d + 1] * w01 + air[d + 3] * w11;
			}

			// Hedefe yönel; uzaktaysa çekim erişimle sınırlı, yani sabit hızla gider.
			let dx = m0 * hx + m2 * hz + offset[v] - x;
			let dy = m3 * hx + m4 * hy + m5 * hz + offset[v + 1] - y;
			let dz = m6 * hx + m7 * hy + m8 * hz + offset[v + 2] - z;
			const far = dx * dx + dy * dy + dz * dz;
			const reach = drive[p + 2];
			if (far > reach * reach) {
				const s = reach / Math.sqrt(far);
				dx *= s;
				dy *= s;
				dz *= s;
			}
			if (swirl > 0.01) {
				// Uzaktaki yana da çekilir, yaklaştıkça düzelir: yerine sarmal çizerek varır.
				const bend = swirl * (far < 1 ? Math.sqrt(far) : 1);
				const straight = dx;
				dx -= dy * bend;
				dy += straight * bend;
			}
			const pull = drive[p];
			const light = drive[p + 3];
			const drag = drive[p + 1];
			const brake = 1 / (1 + drag * dt);
			let vx = (velocity[v] + (dx * pull + windX * light + alongX * drag + inX) * dt) * brake;
			let vy = (velocity[v + 1] + (dy * pull + windY * light + alongY * drag + inY) * dt) * brake;
			let vz = (velocity[v + 2] + dz * pull * dt) * brake;
			// Hız sınırı. Dönen yerin ve dönen şeklin hızı sayılmaz, yoksa parçacık yerine yetişemezdi.
			let baseX = alongX;
			let baseY = alongY;
			let baseZ = 0;
			if (swaying) {
				baseX += s0 * hx + s2 * hz;
				baseY += s3 * hx + s4 * hy + s5 * hz;
				baseZ = s6 * hx + s7 * hy + s8 * hz;
			}
			const ownX = vx - baseX;
			const ownY = vy - baseY;
			const ownZ = vz - baseZ;
			const own = ownX * ownX + ownY * ownY + ownZ * ownZ;
			if (own > most) {
				const s = limit / Math.sqrt(own);
				vx = baseX + ownX * s;
				vy = baseY + ownY * s;
				vz = baseZ + ownZ * s;
			}
			velocity[v] = vx;
			velocity[v + 1] = vy;
			velocity[v + 2] = vz;
			out[p] = x + vx * dt;
			out[p + 1] = y + vy * dt;
			out[p + 2] = z + vz * dt;

			// Hareket ısıtır: duranda doğal sıcaklık, hızlandıkça skalanın sıcak ucu.
			const speed = Math.sqrt(vx * vx + vy * vy + vz * vz) / FAST;
			const rush = Math.sqrt(speed > 1 ? 1 : speed);
			const push = gain * rush * Math.sqrt(rush);
			const goal = heat[i] + (1 - heat[i]) * (push > 1 ? 1 : push);
			const change = goal - out[p + 3];
			out[p + 3] += change * (change > 0 ? warm : cool);
		}
	}

	/** Kaç parçacık hangi kararda. */
	census() {
		const counts = new Array(MODES).fill(0);
		for (let i = 0; i < this.active; i++) counts[this.mode[i]]++;
		return counts;
	}
}
