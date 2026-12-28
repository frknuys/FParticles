/** x, y, z, ... or points with more to say about them. */
export type Points = Float32Array | number[] | {
	points: Float32Array | number[];
	/** Turning parts: radians/s per point. */
	spin?: Float32Array | number[];
	/** Natural heat of each point, 0..1, for example its light. Without it, crowded places are hot. */
	heat?: Float32Array | number[];
	/** true: the points are the surface of an object, so its far side can be hidden. */
	solid?: boolean;
};
/** A function that produces count points. */
export type ShapeMaker<Result extends Points = Points> = (random: () => number, count: number) => Result;

/** A lit 3D object. The model is built on first use (0.1 to 0.5 s), then kept. */
type Solid = ShapeMaker<{ points: Float32Array; heat: Float32Array; solid: true }>;
export const astronaut: Solid;
export const car: Solid;
export const nautilus: Solid;
export const rose: Solid;
export const skull: Solid;
export const whale: Solid;
export const logo: ShapeMaker<Float32Array>;

/** Filled SVG path. Only uppercase M L H V C Z; must enclose an area. size: half of its longer side (1). */
export function fromPath(path: string, size?: number): ShapeMaker<Float32Array>;
/** Image. The green channel is the density. size: half the width (1). */
export function fromPixels(image: { data: ArrayLike<number>; width: number; height: number }, size?: number): ShapeMaker<Float32Array>;
/** Text. Needs the DOM. font: CSS font; size: half the width (1.5). */
export function fromText(text: string, options?: { font?: string; size?: number }): ShapeMaker<Float32Array>;
