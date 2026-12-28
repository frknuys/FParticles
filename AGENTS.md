# AGENTS.md

A summary for AI assistants. It is enough for most tasks; details are in [docs/reference.md](docs/reference.md) and [docs/settings.md](docs/settings.md).

## What this is

A portable engine that computes particle positions. The C99 core (`core/`) is shared by the Swift package (`swift/`) and the WebAssembly + WebGL 2 web library (`web/`). No dependencies. **Not** published on npm: for the web, copy `web/src`.

## Correct usage

Web:

```js
import { FParticles, shapes } from './src/fparticles.js';
const particles = new FParticles(canvas, { profile: 'hologram', count: 60000 });
particles.add('heart', shapes.fromPath('M50 90C10 55 0 35 15 20C30 5 45 15 50 30C55 15 70 5 85 20C100 35 90 55 50 90Z'));
particles.morph('heart');
// when the component unmounts: particles.destroy();
```

Swift:

```swift
let engine = Engine(count: 20_000)!                          // Int → Engine?
if let shape = engine.prepare(points) { engine.morph(to: shape) }  // points: [SIMD3<Float>]
engine.step(dt)                                              // Double, seconds
engine.withParticles { particles in /* SIMD4<Float>: x, y, z, heat */ }
```

C:

```c
fp_engine *e = fp_create(20000, 1);
fp_shape *s = fp_shape_create(e, points, total, NULL, NULL); /* total: number of points, not floats */
fp_morph(e, s);
fp_shape_destroy(s);
fp_step(e, dt);
const float *out = fp_out(e); /* 4 floats × fp_active(e) */
```

## Common mistakes

| Wrong | Right |
|---|---|
| `morph(shapes.skull)` | First `add('skull', shapes.skull)`, then `morph('skull')` |
| Changing the number of particles with `setProfile({ count: 5000 })` | `count` and `size` are read only at creation |
| Giving points in pixels | Units are -1..1, y down, z toward the viewer; ±1.6 at most |
| Looking for `profiles` or `shapes` in Swift or C | They exist only on the web |
| Passing look settings (`glow`, `palette`…) to `setTuning` or `Engine` | Use `setProfile`; `setTuning` takes only the 14 motion settings |
| Storing `engine.out` (JS) | Read it again every frame |
| Letting the `withParticles` buffer escape (Swift) | Copy it inside the closure |
| Leaving the canvas without a size | Give it a width and height in CSS |
| Lowercase commands, `A`, `Q`, `S` or a bare line in `fromPath` | Only `M L H V C Z`, enclosing an area |
| `new FParticles` on every React render | Create once in an effect, `destroy()` in its cleanup |
| Writing a `requestAnimationFrame` loop (web) | `FParticles` draws by itself; you need a loop only when using `Engine` alone |

## Names (complete list)

- Motion (everywhere): `density contrast detail nature speed cooling limit rest swirl wave dullest smartest curve school`
- Look (web): `count size crisp glow scan stitch trail plain solid glitch beam fish star ground palette`
- Profiles (web): `smoke hologram hologram2 ink contour firefly kilim exposure shoal cosmos plain`
- Shapes (web): `skull astronaut rose whale car nautilus logo`, `fromText fromPath fromPixels`

Do not invent names; an unknown setting, profile or shape name throws an error.

## Changing this repository

- Everything about motion lives in `core/fparticles.c`. `web/src/core.wasm.js` is generated; never edit it by hand.
- After changing the core: `cd web && npm run build && npm test`, then `swift test`.
- Keep the order of `fp_random` calls and the `double` intermediates; no `fast-math`.
- A new setting needs the same order in three places: `fp_tuning`, `fp_tuning_default`, and `FIELDS` in `engine.js`. Then update `web/src/engine.d.ts` and `docs/settings.md`.
- Indent with tabs. Docs, comments and error messages are in English; keep comments short. Add no dependencies.
- Architecture: [docs/how-it-works.md](docs/how-it-works.md).
