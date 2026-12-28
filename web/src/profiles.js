/**
 * Profiles: motion settings (see TUNING) and look together.
 * Both are just data; to add one, copy an existing profile and change it.
 */
import { TUNING } from './engine.js';

/**
 * Thermal camera scale, from cold (0) to hot (255). Evenly spaced rgb stops;
 * the gaps are filled in to make a table of 256 colors.
 */
export const THERMAL = [
	[0, 0, 0], [18, 0, 114], [52, 5, 137], [94, 1, 140], [128, 4, 144],
	[169, 1, 144], [189, 15, 143], [205, 31, 112], [217, 56, 70], [229, 78, 17],
	[234, 101, 20], [241, 128, 13], [241, 152, 6], [248, 178, 4], [252, 199, 9],
	[250, 218, 30], [250, 236, 96], [250, 246, 197], [255, 253, 248],
];

/** Smoke: a great many fine particles, dreamy edges. */
export const smoke = {
	...TUNING,
	count: 96000, // number of particles; read only at creation
	size: 1.25, // particle diameter in pixels; read only at creation
	crisp: 0, // 0: the edge of a particle cools off, 1: it fades without changing color
	glow: 0, // light spilling around the particles; 0 turns it off
	scan: 0, // strength of the hologram lines, 0..1; 0 turns them off
	stitch: 0, // weaving: width of a stitch in pixels; 0 turns it off
	trail: 0, // how long the light behind a particle lasts, s; 0 turns it off
	plain: false, // true: the engine's x and y are drawn with no visual processing
	solid: 0, // how much the far side of a solid object is hidden, 0..1
	glitch: 0, // bad reception: slipping bands, flicker and snow, 0..1; 0 turns it off
	beam: 0, // cone of light from a projector below; 0 turns it off
	fish: 0, // 1: every particle is a fish that turns where it swims
	star: 0, // 1: every particle is a star, in front of the Milky Way
	ground: [0, 0, 0], // background color
	palette: THERMAL,
};

/** Hologram: neither blurry nor sharp, fine glowing particles, cyan scale. */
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
	solid: 1,
	ground: [0, 0, 0],
	palette: [
		[0, 0, 0], [2, 14, 38], [3, 32, 74], [4, 56, 112], [6, 84, 150],
		[10, 116, 186], [22, 150, 214], [48, 184, 234], [92, 212, 246], [150, 234, 252],
		[206, 248, 255], [244, 255, 255],
	],
};

/** Hologram 2: an old transmission. Pale blue, projected from below, with bad reception. */
export const hologram2 = {
	density: 0.8,
	contrast: 1.1,
	detail: 0.6,
	nature: 0.35,
	speed: 0.2,
	cooling: 0.8,
	limit: 2.4,
	rest: 0.05,
	wave: 0.04,
	dullest: 0.8,
	smartest: 1,
	curve: 1,
	count: 80000,
	size: 1.7,
	crisp: 0.5,
	glow: 0.5,
	scan: 0.5,
	solid: 0.85,
	glitch: 0.9,
	beam: 1,
	ground: [2, 4, 10],
	palette: [
		[2, 4, 10], [14, 26, 52], [30, 54, 98], [52, 88, 146], [80, 124, 186],
		[112, 160, 216], [148, 192, 236], [184, 216, 248], [216, 236, 255], [244, 250, 255],
	],
};

/** Ink: ink spreading in water on paper; the densest places are seal red. */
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
	solid: 1,
	ground: [240, 232, 215],
	palette: [
		[196, 194, 190], [160, 166, 174], [122, 132, 148], [88, 100, 122], [58, 70, 96],
		[38, 48, 74], [24, 31, 54], [16, 20, 38], [14, 14, 26], [60, 16, 24],
		[158, 28, 28], [204, 44, 32],
	],
};

/** Map lines: a thin bright line between dark bands; the summit is orange. */
const relief = [
	[[8, 40, 40], [84, 170, 136]], [[12, 54, 50], [130, 206, 154]], [[18, 70, 56], [184, 230, 172]],
	[[40, 84, 52], [244, 244, 200]], [[104, 76, 34], [255, 222, 156]], [[170, 62, 26], [255, 190, 124]],
].flatMap(([land, line]) => [land, land, land, land, land, line, line]);

/** Contour: heat reads like a topographic map, and the lines shift as the wave passes. */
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
	solid: 1,
	ground: [3, 12, 14],
	palette: relief,
};

/** Firefly: a faint body in the dark of night; lights come on wherever the wave arrives. */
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
	solid: 1,
	ground: [4, 6, 18],
	palette: [
		[4, 6, 18], [8, 13, 34], [12, 20, 48], [16, 29, 58], [20, 38, 64],
		[26, 46, 64], [44, 60, 52], [118, 108, 36], [214, 176, 40], [255, 214, 84],
		[255, 240, 160], [255, 252, 224],
	],
};

/** Yarns of the rug: no in-between tones, each range of heat is one color of wool. */
const yarns = [[30, 40, 78], [44, 86, 98], [232, 214, 176], [206, 142, 44], [226, 208, 170], [24, 30, 58], [238, 224, 190]]
	.flatMap((yarn) => [yarn, yarn, yarn, yarn, yarn, yarn]);

/** Kilim: particles become stitches, and the shape is woven into madder-red cloth. */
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
	solid: 1,
	ground: [96, 18, 24],
	palette: yarns,
};

/** Exposure: a photograph of lights moving in the dark; a trail cools in color as it fades. */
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
	solid: 1,
	ground: [0, 0, 0],
	palette: [
		[0, 0, 0], [4, 18, 30], [6, 38, 54], [16, 58, 78], [48, 62, 104],
		[98, 58, 120], [152, 58, 116], [204, 74, 104], [238, 112, 104], [250, 160, 128],
		[255, 206, 176], [255, 236, 220], [255, 252, 246],
	],
};

/** Plain: no effects. The engine's default motion, every particle a white dot of the same size. */
export const plain = {
	...TUNING,
	count: 96000,
	size: 1,
	crisp: 1,
	glow: 0,
	scan: 0,
	stitch: 0,
	trail: 0,
	plain: true,
	solid: 0,
	glitch: 0,
	beam: 0,
	fish: 0,
	star: 0,
	ground: [0, 0, 0],
	palette: [[255, 255, 255], [255, 255, 255]],
};

/** Shoal: every particle is a fish. They swim in streams, and together they are the shape. */
export const shoal = {
	density: 0.8,
	contrast: 0.9,
	detail: 0.5,
	nature: 0.3,
	speed: 0.25,
	cooling: 0.35,
	limit: 1.5,
	rest: 0.3,
	swirl: 0.9,
	wave: 0.12,
	dullest: 0.6,
	smartest: 1,
	curve: 1,
	school: 0.05,
	count: 9000,
	size: 14,
	crisp: 1,
	glow: 0.12,
	fish: 1,
	solid: 0.75,
	ground: [4, 38, 66],
	palette: [
		[4, 30, 52], [8, 46, 72], [14, 66, 94], [26, 90, 118], [48, 118, 142],
		[82, 148, 166], [124, 178, 190], [170, 206, 212], [214, 232, 232], [250, 254, 250],
	],
};

/** Cosmos: the shape as a cluster of real-looking stars, in front of the Milky Way. */
export const cosmos = {
	density: 0.9,
	contrast: 1.2,
	detail: 0.6,
	nature: 0.1,
	speed: 0.3,
	cooling: 0.5,
	limit: 1.6,
	rest: 0.03,
	swirl: 1.2,
	wave: 0.05,
	dullest: 0.6,
	smartest: 1,
	curve: 1,
	count: 24000,
	size: 1.3,
	glow: 0.7,
	star: 1,
	solid: 0.9,
	ground: [2, 3, 7],
	palette: [
		[255, 138, 76], [255, 178, 116], [255, 214, 170], [255, 240, 224],
		[238, 242, 255], [198, 215, 255], [158, 186, 255],
	],
};
