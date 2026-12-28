/**
 * Ayar profilleri: hareketin katsayıları (bkz. TUNING) ve görünüş bir arada.
 * İkisi de veri; yenisini eklemek için birini kopyalayıp değiştirmek yeter.
 */
import { TUNING } from './engine.js';

/**
 * Termal kamera skalası, soğuktan (0) sıcağa (255). Eşit aralıklı rgb durakları;
 * araları doldurulup 256 renklik tabloya çevrilir.
 */
export const THERMAL = [
	[0, 0, 0], [18, 0, 114], [52, 5, 137], [94, 1, 140], [128, 4, 144],
	[169, 1, 144], [189, 15, 143], [205, 31, 112], [217, 56, 70], [229, 78, 17],
	[234, 101, 20], [241, 128, 13], [241, 152, 6], [248, 178, 4], [252, 199, 9],
	[250, 218, 30], [250, 236, 96], [250, 246, 197], [255, 253, 248],
];

/** Duman: çok sayıda ince tane, dalgın kenarlar. */
export const smoke = {
	...TUNING,
	count: 96000, // tane sayısı; yalnızca kurulurken okunur
	size: 1.25, // tanenin çapı, piksel; yalnızca kurulurken okunur
	crisp: 0, // 0: tanenin kenarı soğuyarak biter, 1: rengi değişmeden kararır
	glow: 0, // tanelerin çevresine taşan ışık; 0 kapatır
	scan: 0, // hologram çizgilerinin koyuluğu, 0..1; 0 kapatır
	stitch: 0, // dokuma: ilmeğin eni, piksel; 0 kapatır
	trail: 0, // tanenin arkasında kalan ışığın ömrü, sn; 0 kapatır
	ground: [0, 0, 0], // zeminin rengi
	palette: THERMAL,
};

/** Hologram: ne bulanık ne keskin, ışık saçan ince taneler, camgöbeği skala. */
export const hologram = {
	density: 0.65,
	contrast: 1.5,
	detail: 0.6,
	nature: 0.3,
	speed: 0.4,
	cooling: 0.85,
	limit: 2.2,
	rest: 0.08,
	wave: 0.05,
	dullest: 0.5,
	smartest: 1,
	curve: 1.5,
	count: 72000,
	size: 1.6,
	crisp: 0.6,
	glow: 0.65,
	scan: 0.4,
	ground: [0, 0, 0],
	palette: [
		[0, 0, 0], [2, 14, 38], [3, 32, 74], [4, 56, 112], [6, 84, 150],
		[10, 116, 186], [22, 150, 214], [48, 184, 234], [92, 212, 246], [150, 234, 252],
		[206, 248, 255], [244, 255, 255],
	],
};

/** Mürekkep: kâğıdın üstünde suda dağılan çini mürekkebi; en yoğun yer mühür kırmızısı. */
export const ink = {
	density: 0.8,
	contrast: 1.2,
	detail: 0.5,
	nature: 0.3,
	speed: 0.2,
	cooling: 0.9,
	limit: 1.6,
	rest: 0.06,
	wave: 0.04,
	dullest: 0.4,
	smartest: 1,
	curve: 1.5,
	count: 80000,
	size: 1.5,
	crisp: 1,
	glow: 0.8,
	scan: 0,
	ground: [240, 232, 215],
	palette: [
		[196, 194, 190], [160, 166, 174], [122, 132, 148], [88, 100, 122], [58, 70, 96],
		[38, 48, 74], [24, 31, 54], [16, 20, 38], [14, 14, 26], [60, 16, 24],
		[158, 28, 28], [204, 44, 32],
	],
};

/** Haritadaki eğriler: koyu zeminlerin arasında ince parlak çizgi; zirve turuncu. */
const relief = [
	[[8, 40, 40], [84, 170, 136]], [[12, 54, 50], [130, 206, 154]], [[18, 70, 56], [184, 230, 172]],
	[[40, 84, 52], [244, 244, 200]], [[104, 76, 34], [255, 222, 156]], [[170, 62, 26], [255, 190, 124]],
].flatMap(([land, line]) => [land, land, land, land, land, line, line]);

/** Eş yükselti: sıcaklık topografik harita gibi okunur, dalga geçtikçe eğriler kayar. */
export const contour = {
	density: 0.85,
	contrast: 1,
	detail: 0,
	nature: 0,
	speed: 0.3,
	cooling: 0.5,
	limit: 3,
	rest: 0.04,
	wave: 0.08,
	dullest: 0.85,
	smartest: 1,
	curve: 1,
	count: 90000,
	size: 1.8,
	crisp: 1,
	glow: 0,
	scan: 0,
	ground: [3, 12, 14],
	palette: relief,
};

/** Ateşböceği: gece karanlığında silik bir gövde; dalga nereye varırsa orada ışıklar yanar. */
export const firefly = {
	density: 0.25,
	contrast: 1,
	detail: 0.5,
	nature: 0.8,
	speed: 0.5,
	cooling: 0.2,
	limit: 1.8,
	rest: 0.16,
	wave: 0.3,
	dullest: 0.5,
	smartest: 0.95,
	curve: 1,
	count: 26000,
	size: 3,
	crisp: 0.3,
	glow: 1.6,
	scan: 0,
	ground: [4, 6, 18],
	palette: [
		[4, 6, 18], [8, 13, 34], [12, 20, 48], [16, 29, 58], [20, 38, 64],
		[26, 46, 64], [44, 60, 52], [118, 108, 36], [214, 176, 40], [255, 214, 84],
		[255, 240, 160], [255, 252, 224],
	],
};

/** Kilimdeki iplikler: ara ton yok, her sıcaklık aralığı tek bir yün rengidir. */
const yarns = [[30, 40, 78], [44, 86, 98], [232, 214, 176], [206, 142, 44], [226, 208, 170], [24, 30, 58], [238, 224, 190]]
	.flatMap((yarn) => [yarn, yarn, yarn, yarn, yarn, yarn]);

/** Kilim: taneler ilmek olur, şekil kök boyası kırmızısı kumaşa dokunur. */
export const kilim = {
	density: 0.85,
	contrast: 1,
	detail: 0.6,
	nature: 0,
	speed: 0.2,
	cooling: 0.4,
	limit: 1.8,
	rest: 0.02,
	wave: 0.02,
	dullest: 1,
	smartest: 1,
	curve: 1,
	count: 60000,
	size: 2,
	crisp: 1,
	stitch: 4.5,
	ground: [96, 18, 24],
	palette: yarns,
};

/** Uzun poz: karanlıkta gezen ışıkların fotoğrafı; iz söndükçe rengi de soğur. */
export const exposure = {
	density: 0.75,
	contrast: 1.3,
	detail: 0.6,
	nature: 0.4,
	speed: 0.9,
	cooling: 0.4,
	limit: 1.9,
	rest: 0.1,
	swirl: 1.2,
	wave: 0.05,
	dullest: 0.55,
	smartest: 1,
	curve: 1.5,
	count: 36000,
	size: 1.9,
	crisp: 0.5,
	glow: 0.5,
	trail: 0.8,
	ground: [0, 0, 0],
	palette: [
		[0, 0, 0], [4, 18, 30], [6, 38, 54], [16, 58, 78], [48, 62, 104],
		[98, 58, 120], [152, 58, 116], [204, 74, 104], [238, 112, 104], [250, 160, 128],
		[255, 206, 176], [255, 236, 220], [255, 252, 246],
	],
};
