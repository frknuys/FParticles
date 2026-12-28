/**
 * FParticles kütüphanesi: motorun hesapladığı konum ve sıcaklıkları WebGL 2 ile
 * çizer. Hareket ve renk hakkında hiçbir karar burada verilmez.
 */
import { Engine, TUNING } from './engine.js';
import * as profiles from './profiles.js';

const { THERMAL, ...PROFILES } = profiles;
export { Engine, TUNING, THERMAL, PROFILES as profiles };
export * as shapes from './shapes.js';

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 grain; // motorun çıktısı: x, y, z, sıcaklık (0..1)
uniform vec2 size, view, center, pixels;
uniform float scale, point, cell;
out float value;

void main() {
	float w = clamp(grain.z, -2.0, 1.6);
	vec2 p = grain.xy * scale / (1.0 - w * 0.16);
	p -= view * w * min(size.x, size.y) * 0.024;
	p += center;
	// Tek kanal: motorun verdiği değer. Uzaktaki tane biraz daha soğuk görünür.
	value = grain.w * clamp(1.0 + w * 0.3, 0.7, 1.1);
	gl_Position = vec4(p / size * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
	gl_PointSize = point;
	if (cell > 0.0) {
		// Dokuma: tane en yakın ilmeğin üstüne oturur ve onu doldurur.
		vec2 at = (floor((gl_Position.xy * 0.5 + 0.5) * pixels / cell) + 0.5) * cell;
		gl_Position.xy = at / pixels * 2.0 - 1.0;
		gl_PointSize = cell;
	}
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in float value;
uniform float crisp;
uniform bool square;
out vec4 color; // kırmızı: sıcaklık, yeşil: parlaklık
void main() {
	if (square) {
		color = vec4(value, 1.0, 0.0, 1.0);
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

/** Işık izi: önceki kare silinmez, bu renk kadar eksiltilir. */
const FADE = `#version 300 es
precision mediump float;
out vec4 color;
void main() {
	color = vec4(1.0 / 255.0);
}`;

/** Tek kanallı görüntüdeki her piksel (0..255) skaladaki rengini alır. */
const COLORIZE = `#version 300 es
precision highp float;
uniform sampler2D heat, scale;
uniform float glow, scan, time, ratio, cell;
uniform vec3 ground;
out vec4 color;
vec3 tint(float value) {
	return texelFetch(scale, ivec2(int(clamp(value, 0.0, 1.0) * 255.0 + 0.5), 0), 0).rgb;
}
void main() {
	vec2 seen = texelFetch(heat, ivec2(gl_FragCoord.xy), 0).rg;
	vec3 light = mix(ground, tint(seen.r), seen.g);
	if (glow > 0.0) {
		// Işık taşması: görüntünün küçültülmüş halleri, yani hazır bulanıkları. r / g ortalama sıcaklıktır.
		vec2 at = gl_FragCoord.xy / vec2(textureSize(heat, 0));
		float level = log2(ratio);
		vec2 haze = textureLod(heat, at, level + 1.5).rg * 0.45 + textureLod(heat, at, level + 2.5).rg * 0.35 + textureLod(heat, at, level + 3.5).rg * 0.2;
		// Zeminden farkı eklenir: siyahta ışık taşar, açık zeminde mürekkep yayılır.
		light += (tint(haze.r / max(haze.g, 0.004)) - ground) * haze.g * glow;
	}
	if (scan > 0.0) {
		// Hologram: ince yatay çizgiler, yukarı doğru ağır ağır geçen soluk bir ışık bandı.
		float y = gl_FragCoord.y / ratio;
		float line = 0.5 + 0.5 * cos(y * 6.2832 / 4.0);
		float band = exp(-pow((fract(y / 900.0 - time * 0.07) - 0.5) * 14.0, 2.0));
		light *= 1.0 - scan * line + scan * 0.6 * band;
	}
	if (cell > 0.0) {
		// İlmek: V biçiminde iki iplik; zemin de aynı kumaştır.
		vec2 at = fract(gl_FragCoord.xy / cell);
		float thread = abs(fract(at.y - abs(at.x - 0.5) * 1.2) - 0.5) * 2.0;
		float gap = smoothstep(0.0, 0.16, min(at.x, 1.0 - at.x)) * smoothstep(0.0, 0.12, abs(at.x - 0.5));
		light *= 0.5 + 0.6 * (1.0 - thread * thread) * (0.55 + 0.45 * gap);
	}
	color = vec4(light, 1.0);
}`;

/** Renk duraklarından 256 renklik tablo (rgba). */
export function colorTable(stops) {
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
	if (!Object.hasOwn(PROFILES, profile)) throw new Error(`FParticles: "${profile}" adlı profil yok`);
	return PROFILES[profile];
}

export class FParticles {
	/**
	 * @param {HTMLCanvasElement} canvas
	 * @param {object} [options]
	 * @param {number} [options.count] parçacık sayısı (yoksa profilinki; telefonda en çok 36.000)
	 * @param {number} [options.size] tanenin çapı, piksel (yoksa profilinki)
	 * Sayı ve boy burada bir kez seçilir, sonradan değişmez.
	 * @param {number} [options.budget] motorun kare başına harcayabileceği süre, ms
	 * @param {string | object} [options.profile] ayar profili: 'smoke', 'hologram', 'ink', 'contour', 'firefly', 'kilim', 'exposure' ya da kendi nesnen
	 * @param {number[][]} [options.palette] soğuktan sıcağa en az 2 renk durağı (0..255 rgb)
	 * @param {[number, number]} [options.center] şeklin merkezi, tuvalin oranı olarak
	 */
	constructor(canvas, { profile = 'smoke', count, size, budget = 9, palette, center = [0.5, 0.5], seed = 1 } = {}) {
		this.canvas = canvas;
		this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
		if (!this.gl) throw new Error('FParticles: WebGL 2 yok');
		this.small = Math.min(screen.width, screen.height) < 768;
		this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.center = center;
		this.budget = budget;
		/** Her kare çağrılır: şekli döndürmek için { yaw, pitch, scale } döndürür. */
		this.pose = (time) => ({ yaw: time * 0.35, pitch: 0.3, scale: 1 });
		this.stats = { fps: 0, engine: 0, active: 0 };

		const born = { ...PROFILES.smoke, ...named(profile) };
		this.size = size ?? born.size;
		this.engine = new Engine({ count: count ?? Math.min(born.count, this.small ? 36000 : Infinity), seed });
		this.shapes = new Map();
		this.view = [0, 0];
		this.#setup();
		this.setProfile(born);
		if (palette) this.setPalette(palette);
		this.#resize();
		this.observer = new ResizeObserver(() => this.#resize());
		this.observer.observe(canvas);
		this.#request();
	}

	/** Şekil ekle: noktalar [x, y, z, ...] ya da { points, spin }; ya da bunları
	 * döndüren (random, count) => ... fonksiyonu. */
	add(name, shape) {
		const made = typeof shape === 'function' ? shape(this.engine.random, this.engine.count) : shape;
		this.shapes.set(name, this.engine.prepare(made.points ?? made, made.spin));
		return this;
	}

	/** Şekle geç. */
	morph(name) {
		const shape = this.shapes.get(name);
		if (!shape) throw new Error(`FParticles: "${name}" adlı şekil yok`);
		this.engine.morph(shape);
		this.#request();
		return this;
	}

	/** Dağıl: şekli bırak, toz ol. */
	scatter() {
		this.engine.scatter();
		this.#request();
		return this;
	}

	/** false: sıcak parçacık akıllı (varsayılan). true: soğuk parçacık akıllı. */
	setInverse(inverse) {
		this.engine.inverse = inverse;
		return this;
	}

	/**
	 * Ayar profili: hazır birinin adı (bkz. profiles.js) ya da profil nesnesi.
	 * Nesnede yalnızca değişecek ayarlar da olabilir: setProfile({ density: 0.7 }).
	 * Tane sayısı ve boyu değişmez; onlar kurulurken seçilir.
	 */
	setProfile(profile) {
		// Adıyla seçilen profil eksiksiz uygulanır: öncekinden ayar kalmaz.
		const whole = typeof profile === 'string' ? { ...PROFILES.smoke, ...named(profile) } : profile;
		const { count, size, crisp, glow, scan, stitch, trail, ground, palette, ...tuning } = whole;
		this.engine.setTuning(tuning);
		if (crisp !== undefined) this.crisp = crisp;
		if (glow !== undefined) this.glow = glow;
		if (scan !== undefined) this.scan = scan;
		if (stitch !== undefined) this.stitch = stitch;
		if (trail !== undefined) this.trail = trail;
		if (ground) this.ground = ground;
		if (palette) this.setPalette(palette);
		return this;
	}

	/** Sıcaklık ve akıl katsayıları: bkz. engine.js, TUNING. */
	setTuning(tuning) {
		this.engine.setTuning(tuning);
		return this;
	}

	/** Renk skalası: soğuktan sıcağa, eşit aralıklı en az 2 rgb (0..255). */
	setPalette(stops) {
		const { gl } = this;
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.table);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, colorTable(stops));
		gl.activeTexture(gl.TEXTURE0);
		return this;
	}

	destroy() {
		cancelAnimationFrame(this.frame);
		this.observer.disconnect();
		const { gl } = this;
		gl.deleteBuffer(this.grains);
		gl.deleteVertexArray(this.cloud);
		gl.deleteVertexArray(this.blank);
		gl.deleteTexture(this.image);
		gl.deleteTexture(this.table);
		gl.deleteFramebuffer(this.sensor);
		gl.deleteProgram(this.program);
		gl.deleteProgram(this.colorize);
		gl.deleteProgram(this.fade);
	}

	#setup() {
		const { gl, engine } = this;
		this.fade = link(gl, SCREEN, FADE);
		this.colorize = link(gl, SCREEN, COLORIZE);
		gl.useProgram(this.colorize);
		gl.uniform1i(gl.getUniformLocation(this.colorize, 'heat'), 0);
		gl.uniform1i(gl.getUniformLocation(this.colorize, 'scale'), 1);
		this.look = Object.fromEntries(['glow', 'scan', 'time', 'ratio', 'ground', 'cell'].map((name) => [name, gl.getUniformLocation(this.colorize, name)]));
		this.blank = gl.createVertexArray();
		// Sensör: ekran boyunda, 8 bitlik (0..255) sıcaklık görüntüsü; yanında tanenin parlaklığı.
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

		this.program = link(gl, VERTEX, FRAGMENT);
		gl.useProgram(this.program);
		const names = ['size', 'view', 'center', 'scale', 'point', 'crisp', 'pixels', 'cell', 'square'];
		this.at = Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(this.program, name)]));
		this.cloud = gl.createVertexArray();
		gl.bindVertexArray(this.cloud);
		this.grains = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.grains);
		gl.bufferData(gl.ARRAY_BUFFER, engine.out.byteLength, gl.DYNAMIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.clearColor(0, 0, 0, 1);
	}

	#resize() {
		const { canvas } = this;
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		if (!width || !height || (width === this.width && height === this.height)) return;
		this.width = width;
		this.height = height;
		this.ratio = Math.min(devicePixelRatio, 2);
		canvas.width = Math.round(width * this.ratio);
		canvas.height = Math.round(height * this.ratio);
		const { gl } = this;
		gl.bindTexture(gl.TEXTURE_2D, this.image);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, canvas.width, canvas.height, 0, gl.RG, gl.UNSIGNED_BYTE, null);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.sensor);
		gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.image, 0);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		const wide = width >= 600 && width > height;
		this.scale = wide ? Math.min(width * 0.25, height * 0.38) : Math.min(width * 0.44, height * 0.21);
		this.engine.setBounds(width / 2 / this.scale, height / 2 / this.scale);
		this.#request();
	}

	#request() {
		this.frame ||= requestAnimationFrame((ms) => this.#draw(ms));
	}

	#draw(ms) {
		this.frame = 0;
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
			// Bakış kendi kendine hafifçe salınır; derinlik böyle hissedilir.
			// Dokumada salınmaz: ilmek sınırını geçen taneler kumaşı titretirdi.
			const sway = this.stitch > 0 ? 0 : 1;
			view[0] = Math.sin(engine.time * 0.4) * sway;
			view[1] = Math.cos(engine.time * 0.31) * 0.7 * sway;
		}
		stats.active = engine.active;

		gl.bindBuffer(gl.ARRAY_BUFFER, this.grains);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, engine.out, 0, engine.active * 4);
		gl.bindFramebuffer(gl.FRAMEBUFFER, this.sensor);
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		if (this.trail > 0 && !this.still) {
			// Uzun poz: eski görüntü trail saniyede söner; sıcaklığı da düştüğü için rengi kayar.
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
		// Üst üste binen tanelerden en sıcağı görünür; toplansalar kalabalık yer sıcak sanılırdı.
		gl.blendEquation(gl.MAX);
		gl.uniform2f(at.size, this.width, this.height);
		gl.uniform2f(at.view, view[0], view[1]);
		gl.uniform2f(at.center, this.width * this.center[0], this.height * this.center[1]);
		gl.uniform1f(at.scale, this.scale);
		// İnce taneler her ekranda aynı kalır; iri taneler şekille birlikte büyüyüp küçülür.
		const fine = Math.min(this.size, 1.25);
		gl.uniform1f(at.point, (fine + ((this.size - fine) * this.scale) / 300) * this.ratio);
		gl.uniform1f(at.crisp, this.crisp);
		// İlmek ekran pikseline tam oturur, yoksa kumaşta dalga deseni çıkardı.
		const cell = this.stitch > 0 ? Math.max(3, Math.round(((this.stitch * this.scale) / 300) * this.ratio)) : 0;
		gl.uniform1f(at.cell, cell);
		gl.uniform1i(at.square, cell > 0 ? 1 : 0);
		gl.uniform2f(at.pixels, this.canvas.width, this.canvas.height);
		gl.drawArrays(gl.POINTS, 0, engine.active);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.disable(gl.BLEND);
		// Süzgeç küçük boyları ister; ışık taşması yoksa hazırlanmaları boşuna olurdu.
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this.glow > 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
		if (this.glow > 0) gl.generateMipmap(gl.TEXTURE_2D);
		gl.useProgram(this.colorize);
		gl.uniform1f(this.look.glow, this.glow);
		gl.uniform1f(this.look.scan, this.scan);
		gl.uniform3f(this.look.ground, this.ground[0] / 255, this.ground[1] / 255, this.ground[2] / 255);
		gl.uniform1f(this.look.time, engine.time);
		gl.uniform1f(this.look.ratio, this.ratio);
		gl.uniform1f(this.look.cell, cell);
		gl.bindVertexArray(this.blank);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.useProgram(this.program);
		gl.bindVertexArray(this.cloud);
		gl.enable(gl.BLEND);
	}

	/** Süre bütçesi: motor yavaş kalırsa kare düşmez, parçacık sayısı azalır. */
	#govern(cost, dt) {
		const { engine, stats } = this;
		stats.engine += (cost - stats.engine) * 0.05;
		if (dt > 0) stats.fps += (1 / dt - stats.fps) * 0.05;
		this.ticks = (this.ticks ?? 0) + 1;
		if (this.ticks < 90 || this.ticks % 20) return; // ısınma, sonra seyrek ayar
		const least = Math.min(engine.count, 8000);
		if (stats.engine > this.budget) {
			engine.active = Math.max(least, Math.floor(engine.active * 0.93));
		} else if (stats.engine < this.budget * 0.75 && engine.active < engine.count) {
			engine.active = Math.min(engine.count, Math.ceil(engine.active * 1.03));
		}
	}
}
