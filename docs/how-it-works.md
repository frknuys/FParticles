# How it works

## Code map

```
core/fparticles.c            the whole engine
core/include/fparticles.h    C interface and the definition of the settings
swift/FParticles/            Swift face of the C core
swift/Tests/                 Swift tests
web/src/engine.js            JavaScript face of the C core
web/src/core.wasm.js         GENERATED: the core as WebAssembly
web/src/fparticles.js        WebGL 2 renderer
web/src/profiles.js          built-in looks (data only)
web/src/shapes.js            shapes from text, SVG and images
web/src/objects.js           ready-made 3D objects, modeled with distance functions and lit
web/src/*.d.ts               type definitions
web/wasm/                    WebAssembly build
web/test/                    JavaScript tests
```

The rule: **motion and heat are computed only in `core`.** The renderer makes no decisions; it only shows.

## One frame

```
fp_step(dt)
 ├─ weather   wind blows over a grid, traces of the crowd fade
 ├─ hurry     the current speed limit: limit while the shape changes, rest when it stands
 ├─ think     a small slice of particles decides (~8 times a second each)
 └─ act       everyone moves, and heats up or cools down
```

The expensive work (`think`: trigonometry, exponentials) is done rarely. The only loop that visits every particle on every frame is `act`, and it is plain arithmetic. Particles never look at each other; they read the crowd and the wind from a coarse 64×40 grid. That is why the cost grows in proportion to the number of particles.

### Decisions

Each particle scores three options and takes the highest:

| Decision | When it wins |
|---|---|
| Stay home (`HOME`) | It is clever |
| Wander (`ROAM`) | It is bored, or not very clever |
| Follow the flow (`FOLLOW`) | It is on its way, those around it move the same way, and it is sociable |

Noise is mixed into the scores of the less clever. Some of the dullest are "strays": they drift in the aura just outside the shape.

### Heat

The natural heat of the place (how crowded it is), plus a moving wave, plus an inborn difference, then cooling with distance from home. `act` adds the heat of motion. Particles heat up fast and cool down slowly.

## Preparing a shape

`fp_shape_create` computes these once:

1. **Crowding**, at two scales (40³ and 72³ grids). It is then turned into a ranking, so every shape uses the whole color scale. Skipped when the shape brings its own `heat`.
2. **Aura**: the way from each point to the nearest outside of the shape. The outside is found by filling from a corner, so the inside of a hollow shape does not count.
3. **Neighbor order** (Morton): during a morph, a nearby particle goes to a nearby place.

## Drawing (web)

1. Particles are drawn as points into an image of heat, not color. Of overlapping ones, the hottest shows.
2. A last pass colors that image with the palette and adds light, lines and the background.

For `solid`, one step comes first: the depth of the nearest particles is drawn into a small image, and particles behind it are dimmed.

## Speed

On a Mac with an Apple processor, 96,000 particles, approximately:

| | Time |
|---|---|
| C, per frame | 3.7 ms |
| WebAssembly (Node), per frame | 4.7 ms |
| Preparing a shape (once) | 14 ms, plus about 15 ms to generate a ready-made one (the first use of a 3D object also builds its model: 80–490 ms) |

## Making changes

If you touched the core, rebuild the WebAssembly version and commit it. You need a `clang` with the WebAssembly target (the one on macOS will do); no separate linker or package is needed.

```sh
cd web
npm run build   # core/fparticles.c → src/core.wasm.js
npm test
```

```sh
swift test
```

### Things to respect

- When adding a setting, keep the same order in `fp_tuning`, `fp_tuning_default` and `FIELDS` in `engine.js`. Update `engine.d.ts` and [settings](settings.md) too.
- Intermediate results are `double`, stored values are `float`. Do not use options like `fast-math`: the same seed would stop giving the same result.
- The order of `fp_random` calls is part of the behavior. An extra call changes the whole swarm.
- Grid indices go through `clamp`, which also turns NaN into a safe index. Keep it that way.
- Do not put trigonometry or memory allocation in `act`.
