# FParticles

A portable particle engine. Tens of thousands of particles wander, notice, and gather into shapes.

Every particle has a single value: its temperature. It decides the particle's color, and also how clever it is. Hot particles find their place right away. Cold ones daydream and take the long way round.

The engine **draws nothing**. Each frame it gives you four numbers per particle: `x, y, z, heat`. Draw them with Metal, OpenGL, WebGL or anything else. For the web, a renderer is included.

| Where will you use it? | What you get | Folder |
|---|---|---|
| Website | Engine (WebAssembly), WebGL 2 renderer, ready-made 3D shapes, 11 looks | [`web`](web) |
| iPhone, iPad, Mac | Swift package: the engine | [`swift`](swift) |
| Anywhere else | One C file and its header: the engine | [`core`](core) |

## Web

Copy the `web/src` folder into your project. There is no build step and nothing to install. Open the page from a server (modules do not load over `file://`).

```html
<canvas style="display: block; width: 100%; height: 100vh"></canvas>
<script type="module">
import { FParticles, shapes } from './src/fparticles.js';

const particles = new FParticles(document.querySelector('canvas'), { profile: 'hologram' });
particles.add('skull', shapes.skull);
particles.add('text', shapes.fromText('Hello'));
particles.morph('skull');
setTimeout(() => particles.morph('text'), 5000);
</script>
```

## Swift

In Xcode, choose *File › Add Package Dependencies* and enter the address of this repository.

```swift
import Foundation
import FParticles

let engine = Engine(count: 20_000)!

// A shape is any number of points. Here, a circle.
let circle = (0..<2_000).map { k -> SIMD3<Float> in
	let angle = Float(k) / 2_000 * 2 * .pi
	return SIMD3(0.8 * cos(angle), 0.8 * sin(angle), 0)
}
if let shape = engine.prepare(circle) { engine.morph(to: shape) }

// Every frame:
engine.step(1.0 / 60)
engine.withParticles { particles in
	for p in particles { _ = (p.x, p.y, p.z, p.w) } // p.w: heat
}
```

## C

Add `core/fparticles.c` and `core/include/fparticles.h` to your project.

```c
#include "fparticles.h"

int main(void) {
	const float square[] = {-0.7f, -0.7f, 0, 0.7f, -0.7f, 0, 0.7f, 0.7f, 0, -0.7f, 0.7f, 0};
	fp_engine *engine = fp_create(20000, 1);
	fp_shape *shape = fp_shape_create(engine, square, 4, NULL, NULL);
	fp_morph(engine, shape);
	fp_shape_destroy(shape);

	for (int frame = 0; frame < 300; frame++) {
		fp_step(engine, 1.0 / 60);
		const float *particle = fp_out(engine); /* x, y, z, heat, x, y, z, ... */
		(void)particle; /* draw the first fp_active(engine) particles */
	}
	fp_destroy(engine);
	return 0;
}
```

## Documentation

| Document | What is in it |
|---|---|
| [Reference](docs/reference.md) | Every function in Web, Swift and C; coordinates; drawing to the screen |
| [Settings](docs/settings.md) | Every setting with its range, the built-in profiles, and recipes |
| [How it works](docs/how-it-works.md) | Inside the engine, code map, building and testing |
| [AGENTS.md](AGENTS.md) | A short, complete summary for AI assistants |

## Known limits

- The web side needs WebGL 2 and WebAssembly. Chrome versions from before 2023 may refuse to load a WebAssembly file of this size the way the library loads it.
- On pages with a content security policy (CSP), `script-src` must include `'wasm-unsafe-eval'`.
- Ready-made shapes and profiles exist only on the web side. In Swift and C you supply the points and settings.
- Not yet tried on real phones or in Safari. The Swift package is tested on macOS, but not yet in an iOS app.

## License

[MIT](LICENSE)
