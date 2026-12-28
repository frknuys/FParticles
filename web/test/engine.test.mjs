import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Engine, TUNING } from '../src/engine.js';
import * as profiles from '../src/profiles.js';
import * as shapes from '../src/shapes.js';

const ready = ['skull', 'astronaut', 'rose', 'whale', 'car', 'nautilus', 'logo'];
const run = (engine, frames) => {
	for (let i = 0; i < frames; i++) engine.step(1 / 60);
};
const enter = (engine, name) => {
	const made = shapes[name](engine.random, engine.count);
	const shape = engine.prepare(made.points ?? made, made.spin, made.heat);
	engine.morph(shape);
	return shape;
};

test('the same seed gives the same swarm, another seed a different one', () => {
	const swarm = (seed) => {
		const engine = new Engine({ count: 3000, seed });
		enter(engine, 'rose');
		run(engine, 120);
		engine.scatter();
		run(engine, 60);
		return engine.out.slice();
	};
	assert.deepEqual(swarm(4), swarm(4));
	assert.notDeepEqual(swarm(4), swarm(5));
});

test('every ready-made shape gathers; positions are finite, heat is 0..1', () => {
	const engine = new Engine({ count: 4000 });
	engine.setTuning({ dullest: 1, smartest: 1 });
	for (const name of ready) {
		engine.release(enter(engine, name));
		run(engine, 400);
		assert.equal(engine.census()[0], 4000, name);
		const { out } = engine;
		assert.ok(out.every(Number.isFinite), name);
		for (let i = 3; i < out.length; i += 4) assert.ok(out[i] >= 0 && out[i] <= 1.0001, name);
	}
});

test('a particle that slept wakes at the right angle of its turning place', () => {
	const count = 2000;
	const points = Float32Array.from({ length: count * 3 }, (_, k) => (k % 3 ? 0 : 0.3 + (0.5 * k) / (count * 3)));
	const engine = new Engine({ count });
	engine.setTuning({ dullest: 1, smartest: 1 });
	engine.morph(engine.prepare(points, new Float32Array(count).fill(1)));
	run(engine, 300);
	engine.active = 1000;
	run(engine, 200);
	engine.active = count;
	run(engine, 2);
	const angle = (i) => Math.atan2(engine.out[i * 4 + 1], engine.out[i * 4]);
	const mean = (from) => {
		let x = 0;
		let y = 0;
		for (let i = from; i < from + 1000; i++) [x, y] = [x + Math.cos(angle(i)), y + Math.sin(angle(i))];
		return Math.atan2(y, x);
	};
	const apart = mean(0) - mean(1000);
	assert.ok(Math.abs(Math.atan2(Math.sin(apart), Math.cos(apart))) < 0.03);
});

test('given heat is used as is, and a school keeps circling near its place', () => {
	const engine = new Engine({ count: 1000 });
	engine.setTuning({ dullest: 1, smartest: 1, density: 1, contrast: 1, nature: 0, wave: 0, speed: 0 });
	const points = Float32Array.from({ length: 3000 }, (_, k) => (k % 3 === 0 ? (k < 1500 ? -0.5 : 0.5) : 0));
	const heat = Float32Array.from({ length: 1000 }, (_, k) => (k < 500 ? 0 : 1));
	engine.morph(engine.prepare(points, undefined, heat));
	run(engine, 600);
	const mean = (side) => {
		const own = [...Array(1000).keys()].filter((i) => engine.out[i * 4] * side > 0);
		return own.reduce((sum, i) => sum + engine.out[i * 4 + 3], 0) / own.length;
	};
	assert.ok(mean(1) > mean(-1) + 0.5, `${mean(1)} ${mean(-1)}`);
	engine.setTuning({ school: 0.1, rest: 0.4 });
	run(engine, 200);
	const before = engine.out.slice();
	run(engine, 60);
	let moved = 0;
	for (let i = 0; i < 1000; i++) {
		assert.ok(Math.abs(Math.abs(engine.out[i * 4]) - 0.5) < 0.35);
		moved += Math.hypot(engine.out[i * 4] - before[i * 4], engine.out[i * 4 + 1] - before[i * 4 + 1]) / 1000;
	}
	assert.ok(moved > 0.02, String(moved));
});

test('bad input gives a clear error', () => {
	const engine = new Engine({ count: 100 });
	assert.throws(() => new Engine({ count: 0 }), /cannot create/);
	assert.throws(() => new Engine({ count: 1.5 }), /cannot create/);
	assert.throws(() => engine.prepare([]), /no points/);
	assert.throws(() => engine.prepare([NaN, 0, 0]), /cannot prepare/);
	assert.throws(() => engine.prepare([0, 0, 0], undefined, []), /heat/);
	assert.throws(() => engine.prepare([0, 0, 0], undefined, [NaN]), /cannot prepare/);
	assert.throws(() => engine.setTuning({ densty: 1 }), /densty/);
	assert.throws(() => engine.setTuning({ density: undefined }), /density/);
	assert.throws(() => shapes.fromPath('M0 0L10 10')(engine.random, 10), /empty inside/);
	assert.throws(() => shapes.fromPath('M0 0Q1 1 2 2Z')(engine.random, 10), /unsupported/);
	engine.setBounds(0, 0);
	engine.setTransform(NaN, 0);
	run(engine, 30);
	assert.ok(engine.out.every(Number.isFinite));
});

test('setting names in the profiles and docs are real', () => {
	const { THERMAL, ...all } = profiles;
	const known = Object.keys(all.smoke);
	const guide = readFileSync(new URL('../../docs/settings.md', import.meta.url), 'utf8');
	for (const [name, profile] of Object.entries(all)) {
		for (const key of Object.keys(profile)) assert.ok(known.includes(key), `${name}.${key}`);
		assert.ok(guide.includes(`| \`${name}\` |`), name);
		assert.ok(guide.includes(`${profile.count.toLocaleString('en-US')} |`), name);
	}
	for (const key of known) {
		const value = all.smoke[key];
		const row = guide.split('\n').find((line) => line.startsWith(`| \`${key}\` |`));
		assert.ok(row, key);
		if (typeof value === 'number') assert.equal(row.split('|')[2].trim(), String(value), key);
	}
	assert.deepEqual(Object.keys(TUNING), known.slice(0, 14));
});
