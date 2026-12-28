# Reference

- [Shared concepts](#shared-concepts): read this first
- [Web](#web)
- [Swift](#swift)
- [C](#c)
- [Writing your own renderer](#writing-your-own-renderer)

## Shared concepts

**Particle.** Four 32-bit floats: `x, y, z, heat`. Heat is between 0 and 1. Turning it into a color is the renderer's job.

**Coordinates.** Not pixels. 1 unit is roughly half the size of the shape.

| Axis | Direction |
|---|---|
| x | right |
| y | **down** (like a screen; the opposite of OpenGL and Metal) |
| z | toward the viewer |

The center is (0, 0, 0). Keep the points of a shape within -1.6..1.6, preferably -1..1.

**Shape.** A list of points: `x, y, z, x, y, z, ...`. It does not need as many points as there are particles. If the numbers differ, particles are assigned to points at random. More points make a smoother shape.

**Preparing and morphing.** Preparing a shape is expensive (about 15 ms for 96,000 particles) and is done once. Morphing to it is cheap (about 5 ms).

**Seed.** The same seed, the same steps and the same calls give the same motion. Math libraries can differ in the last digit, so results are not guaranteed to be identical across platforms.

**Active count (`active`).** How many of the created particles are processed. Lowering it thins the shape without breaking it. This is how you gain speed on a slow device.

## Web

```js
import { FParticles, Engine, shapes, profiles, colorTable, THERMAL, TUNING } from './src/fparticles.js';
```

Type definitions sit next to the code (`fparticles.d.ts`), and your editor finds them by itself.

### `new FParticles(canvas, options)`

Takes over the canvas and starts drawing at once. Size the canvas with CSS; the library follows changes. Throws if WebGL 2 is missing.

| Option | Default | Meaning |
|---|---|---|
| `profile` | `'smoke'` | Name of a built-in profile, or a settings object ([settings](settings.md)) |
| `count` | from the profile | Number of particles. If omitted, at most 36,000 on small screens. **Cannot change later** |
| `size` | from the profile | Particle diameter in pixels. **Cannot change later** |
| `budget` | `9` | Engine time allowed per frame, in ms. When exceeded, the active count drops |
| `palette` | from the profile | At least 2 colors from cold to hot: `[[r, g, b], ...]`, 0..255 |
| `center` | `[0.5, 0.5]` | Center of the shape, as a fraction of the canvas |
| `seed` | `1` | Seed |

### Methods

All except `destroy` return the object itself, so calls can be chained.

| Method | What it does |
|---|---|
| `add(name, shape)` | Prepares a shape. Adding the same name again replaces the old one |
| `morph(name)` | Morphs to the shape. Throws if the name was never added |
| `scatter()` | Lets go of the shape and turns to dust |
| `setProfile(name or object)` | Name: applies the whole profile. Object: changes only the given settings |
| `setTuning(object)` | Motion settings only |
| `setPalette(colors)` | Color scale |
| `setInverse(bool)` | `true`: cold particles are the clever ones. Colors do not change |
| `destroy()` | Stops drawing and frees GPU resources. Call it when removing the canvas |

### Properties

| Property | Meaning |
|---|---|
| `pose` | Function called every frame: `(time) => ({ yaw, pitch, scale })`. Turns the shape |
| `stats` | `{ fps, engine, active }`: frame rate, engine time (ms), particles processed |
| `engine` | The underlying `Engine` |

```js
particles.pose = () => ({ yaw: 0, pitch: 0, scale: 1 });              // front view, still
particles.pose = (time) => ({ yaw: time * 0.35, pitch: 0.3, scale: 1 }); // keep turning
```

By default the shape sways gently from side to side. With continuous turning, text reads backwards for half of each turn.

### Giving it a shape

`add` accepts three forms:

```js
particles.add('triangle', [0, -0.8, 0, 0.8, 0.6, 0, -0.8, 0.6, 0]);  // x, y, z, x, y, z, ...
particles.add('wheel', { points, spin });                            // spin: radians/s per point
particles.add('statue', { points, heat, solid: true });              // heat: light per point, 0..1
particles.add('sphere', (random, count) => {                         // produce count points
	const points = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const up = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - up * up);
		points.set([Math.cos(a) * r * 0.8, up * 0.8, Math.sin(a) * r * 0.8], i * 3);
	}
	return points;
});
```

Without `heat`, crowded places are hot. `solid: true` says that the points are the surface of an object, so its far side can be hidden (how much: the `solid` setting of the profile).

`random` is the engine's seeded generator. Use it instead of `Math.random` to get the same result every time.

| Ready-made (`shapes.…`) | |
|---|---|
| `skull`, `astronaut`, `rose`, `whale`, `car`, `nautilus` | Lit 3D objects. Pass as is: `add('skull', shapes.skull)`. The first use builds the model (0.1 to 0.5 s) |
| `logo` | Pass as is |
| `fromText(text, { font, size })` | Text. `size`: half the width (1.5). The font must already be loaded |
| `fromPath(path, size)` | Filled SVG path. Only uppercase `M L H V C Z`. Must enclose an area |
| `fromPixels({ data, width, height }, size)` | Image (`ImageData`). The green channel is the density |

### What it does by itself

- Stops while the canvas is off screen.
- Lowers the active count when the engine exceeds its budget, and raises it again when there is room.
- If the browser takes the GPU away, waits and continues where it left off.
- If the user prefers reduced motion (`prefers-reduced-motion`), does not animate; it draws the finished shape, still. The preference is read at creation.

### Engine only: `Engine`

If you draw yourself (Canvas 2D, three.js, a server), `engine.js` is enough. It needs no DOM and also runs in Node.

```js
import { Engine } from './src/engine.js';

const engine = new Engine({ count: 5000, seed: 1 });
engine.morph(engine.prepare([0, -0.8, 0, 0.8, 0.6, 0, -0.8, 0.6, 0]));
engine.step(1 / 60);
const [x, y, z, heat] = engine.out; // the first particle
```

| Member | Meaning |
|---|---|
| `out` | `Float32Array`: `x, y, z, heat, ...`. **Do not store it; read it again every frame.** When memory grows, the old one becomes empty |
| `count`, `active`, `time`, `inverse`, `tuning` | Total, processed, elapsed time, inverted cleverness, current settings |
| `prepare(points, spin?, heat?)` | Prepares a shape and returns it |
| `morph(shape)`, `scatter()`, `release(shape)` | Morph, scatter, free the shape's memory |
| `step(dt)` | Advances by `dt` seconds. Counts as 1/30 at most |
| `settle()` | Skips the motion; everyone takes their place |
| `setBounds(halfWidth, halfHeight)` | Visible area, in units |
| `setTransform(yaw, pitch, scale)` | Pose of the shape |
| `setTuning(object)` | Motion settings |
| `census()` | Counts: `[home, roaming, following]` |
| `random()` | Seeded random number, 0..1 |

## Swift

```swift
import FParticles
```

| Member | Meaning |
|---|---|
| `Engine(count:seed:)` | Creates an engine. `nil` if the count is outside 1..16,000,000 or memory runs out |
| `prepare(_:spin:heat:) -> Shape?` | Prepares `[SIMD3<Float>]`. `nil` for empty or non-finite points, or if the `spin` or `heat` count does not match |
| `morph(to:) -> Bool` | Morphs to a shape. `false` if it was prepared for a different `count` |
| `scatter()`, `settle()` | Scatter; skip the motion and take places |
| `step(_:)` | Advances, in seconds. Counts as 1/30 at most |
| `withParticles { }` | The active particles as `UnsafeBufferPointer<SIMD4<Float>>`. Valid only inside the closure |
| `count`, `active`, `time`, `inverse` | Same as on the web |
| `tuning` | `Tuning`: the 14 motion settings. `engine.tuning.density = 0.8` takes effect at once; the default is `Tuning.standard` |
| `setBounds(halfWidth:halfHeight:)`, `setTransform(yaw:pitch:scale:)` | Visible area and pose |
| `random()` | Seeded random number |

A `Shape` frees its own memory. Use an engine from one thread at a time.

A complete SwiftUI example. `Canvas` is enough for a few thousand particles; use Metal for more:

```swift
import FParticles
import SwiftUI

final class Swarm {
	let engine = Engine(count: 3_000)!
	var before: Date?

	init() {
		let circle = (0..<3_000).map { k -> SIMD3<Float> in
			let angle = Float(k) / 3_000 * 2 * .pi
			return SIMD3(0.8 * cos(angle), 0.8 * sin(angle), 0)
		}
		if let shape = engine.prepare(circle) { engine.morph(to: shape) }
	}

	func draw(_ context: GraphicsContext, _ size: CGSize, _ now: Date) {
		let scale = min(size.width, size.height) * 0.4
		guard scale > 0 else { return }
		engine.setBounds(halfWidth: size.width / 2 / scale, halfHeight: size.height / 2 / scale)
		engine.step(now.timeIntervalSince(before ?? now))
		before = now
		engine.withParticles { particles in
			for p in particles {
				let x = size.width / 2 + CGFloat(p.x) * scale
				let y = size.height / 2 + CGFloat(p.y) * scale
				let color = Color(hue: 0.7 - 0.7 * Double(p.w), saturation: 0.9, brightness: 0.4 + 0.6 * Double(p.w))
				context.fill(Path(CGRect(x: x, y: y, width: 2, height: 2)), with: .color(color))
			}
		}
	}
}

struct ParticlesView: View {
	@State private var swarm = Swarm()

	var body: some View {
		TimelineView(.animation) { timeline in
			Canvas { context, size in swarm.draw(context, size, timeline.date) }
		}
		.background(.black)
	}
}
```

For Metal, copy the particles into a buffer in one go:

```swift
import FParticles
import Metal

func upload(_ engine: Engine, to buffer: MTLBuffer) {
	engine.withParticles { particles in
		buffer.contents().copyMemory(from: particles.baseAddress!, byteCount: particles.count * MemoryLayout<SIMD4<Float>>.stride)
	}
}
```

## C

The header is the full reference: [`core/include/fparticles.h`](../core/include/fparticles.h). C99, depending only on the standard library.

```sh
cc -O2 -Icore/include app.c core/fparticles.c -lm
```

| Rule | |
|---|---|
| `fp_create` / `fp_destroy` | Returns `NULL` when memory runs out; check it |
| `fp_shape_create` / `fp_shape_destroy` | `spin` and `heat` may be `NULL`. `NULL` for empty or non-finite points. `fp_morph` copies the shape, so you can destroy it right after |
| `fp_out` | The address stays the same for the life of the engine; fetch it once |
| `fp_morph` | Returns 0 if the particle counts do not match |
| Invalid numbers | A tuning, pose or bounds containing NaN or infinity is ignored; the old one stays |
| Threads | Use an engine from one thread at a time. Separate engines are independent |

## Writing your own renderer

Four steps, the same in every language:

1. **Pick a scale.** `scale = min(width, height) * 0.4` pixels. 1 unit becomes that many pixels.
2. **Report the area.** `setBounds(width / 2 / scale, height / 2 / scale)`. Again whenever the size changes.
3. **Advance every frame.** `step(elapsed seconds)`.
4. **Draw.** `screenX = width / 2 + x * scale`, `screenY = height / 2 + y * scale`.

In OpenGL and Metal, y points up, so flip it in clip space: `(x * scale / (width / 2), -y * scale / (height / 2))`.

For depth, enlarge what is near using `z`: the web renderer multiplies positions by `1 / (1 - z * 0.16)`. Where particles overlap, do not add their colors; show the hottest one (`MAX` blending on the web). Otherwise crowded places look hot when they are not.
