# Settings

There are two kinds:

- **Motion settings** belong to the engine. They are the same in Web, Swift and C.
- **Look settings** belong to the WebGL renderer. They exist only on the web.

On the web, both go in the same object. An unknown name throws an error, so typos do not go unnoticed.

```js
particles.setProfile('ink');                        // built-in profile, applied in full
particles.setProfile({ density: 0.7, glow: 0.5 });  // change only these
```

```swift
engine.tuning.density = 0.7
```

## Motion settings

The "Range" column lists useful values, not hard limits.

| Name | Default | Range | When you raise it |
|---|---|---|---|
| `density` | 0.6 | 0..1 | Crowded places get hotter |
| `contrast` | 1.5 | 0.5..3 | Only the most crowded places heat up; hot and cold differ more sharply |
| `detail` | 0 | 0..1 | Heat follows fine detail; edges cool down |
| `nature` | 0.2 | 0..1 | Neighboring particles differ more in heat; the image looks grainier |
| `speed` | 0.8 | 0..1.5 | Moving particles heat up more |
| `cooling` | 0.65 | 0..1 | Particles far from their place cool down more |
| `limit` | 2.2 | 0.5..4 | Faster travel while the shape changes (units/s) |
| `rest` | 0.12 | 0.02..1 | Livelier fidgeting while the shape stands still (units/s) |
| `swirl` | 0 | 0..2 | Paths curl like a whirlpool during a morph |
| `wave` | 0.06 | 0..0.3 | The wave of color moving over the shape gets stronger |
| `dullest` | 0 | 0..1 | The least clever particle gets cleverer; the shape tightens up |
| `smartest` | 0.9 | 0..1 | The cleverest particle stays closer to its place |
| `curve` | 3 | 0..6 | Cleverness is left to the extremes; more particles daydream |
| `school` | 0 | 0..0.15 | Particles swim wider circles around their place, in streams, like fish (radius) |

**Cleverness** comes from heat: the coldest particle has `dullest`, the hottest has `smartest`, and `curve` bends what lies between. Particles with little of it notice late, leave their place and wander around the shape.

## Look settings (web only)

| Name | Default | Range | Meaning |
|---|---|---|---|
| `count` | 96000 | 1000..150000 | Number of particles. Read only at creation |
| `size` | 1.25 | 1..4, fish 10..18 | Particle diameter in pixels. Read only at creation |
| `crisp` | 0 | 0..1 | 0: the edge of a particle cools off. 1: it fades without changing color |
| `glow` | 0 | 0..2 | Light spilling into the surroundings |
| `scan` | 0 | 0..1 | Strength of the hologram lines |
| `stitch` | 0 | 3..10 | Width of a woven stitch in pixels |
| `trail` | 0 | 0..3 | How long light trails last, in seconds |
| `plain` | `false` | | `true`: the engine's x and y as square dots, with no depth or view effects |
| `solid` | 0 | 0..1 | How much the far side of a solid object is hidden. Works for the ready-made 3D objects and shapes added with `solid: true` |
| `glitch` | 0 | 0..1 | Bad reception: bands slip sideways, the light flickers, there is snow |
| `beam` | 0 | 0..1.5 | Cone of light from a projector below the shape |
| `fish` | 0 | 0 or 1 | 1: every particle is a fish that turns where it swims, under water. Use with `school` |
| `star` | 0 | 0 or 1 | 1: every particle is a twinkling star with its own color, in front of the Milky Way |
| `ground` | `[0, 0, 0]` | 0..255 | Background color |
| `palette` | `THERMAL` | at least 2 colors | Evenly spaced colors from cold to hot |

For every setting from `glow` to `star` whose default is 0, 0 means off and costs nothing.

## Built-in profiles (web only)

| Name | Look | Particles |
|---|---|---|
| `smoke` | Smoke in thermal colors (default) | 96,000 |
| `hologram` | Cyan light and scan lines | 72,000 |
| `hologram2` | An old transmission: pale blue, projected from below, with bad reception | 80,000 |
| `ink` | Ink spreading on paper | 80,000 |
| `contour` | Lines of a topographic map | 90,000 |
| `firefly` | Lights blinking in the dark | 26,000 |
| `kilim` | A rug woven stitch by stitch | 60,000 |
| `exposure` | Long exposure: light trails and swirling morphs | 36,000 |
| `shoal` | A school of fish in the sea; together they are the shape | 9,000 |
| `cosmos` | A star cluster in front of the Milky Way | 24,000 |
| `plain` | No effects: the engine's positions as white dots | 96,000 |

`setProfile` does not change the number or size of particles. To change those too, call `destroy()` and create a new `FParticles`.

Your own profile is a plain object. At creation, whatever you leave out comes from `smoke`:

```js
const ember = {
	density: 0.8, dullest: 0.4, count: 50000, size: 1.6, glow: 0.6,
	ground: [10, 4, 2],
	palette: [[10, 4, 2], [120, 24, 8], [240, 110, 20], [255, 230, 170]],
};
const particles = new FParticles(canvas, { profile: ember });
```

## Recipes

| What you want | Settings |
|---|---|
| A clearer shape | `dullest: 0.7` or higher, `detail: 0.6` |
| Nobody runs off | `dullest: 1, smartest: 1` |
| Looser, like smoke | `dullest: 0, curve: 4` |
| Almost no movement at rest | `rest: 0.02, wave: 0.02` |
| Slow, solemn morphs | `limit: 1` |
| Text is hard to read | `profile: 'hologram'` or `'ink'`, `detail: 0.6, dullest: 0.8` |
| Slow device | Lower `count`; once created, the engine's `active` count adjusts itself |
