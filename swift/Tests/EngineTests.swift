import XCTest
@testable import FParticles

final class EngineTests: XCTestCase {
	/// A circle with radius 0.8.
	func ring(_ count: Int) -> [SIMD3<Float>] {
		(0..<count).map { k in
			let angle = Float(k) / Float(count) * 2 * .pi
			return SIMD3(0.8 * cos(angle), 0.8 * sin(angle), 0)
		}
	}

	func positions(_ engine: Engine) -> [SIMD4<Float>] { engine.withParticles(Array.init) }

	func testParticlesGatherIntoShape() throws {
		let engine = try XCTUnwrap(Engine(count: 5000))
		engine.tuning.dullest = 1
		engine.tuning.smartest = 1
		var shape = engine.prepare(ring(500))
		XCTAssertTrue(engine.morph(to: try XCTUnwrap(shape)))
		shape = nil // the engine copied the shape; releasing it must be safe
		for _ in 0..<600 { engine.step(1.0 / 60) }
		let near = positions(engine).filter { abs(($0.x * $0.x + $0.y * $0.y).squareRoot() - 0.8) < 0.05 }
		XCTAssertGreaterThan(near.count, 4900)
		XCTAssertTrue(positions(engine).allSatisfy { $0.w >= 0 && $0.w <= 1.0001 })
	}

	func testSameSeedSameSwarm() throws {
		func run() throws -> [SIMD4<Float>] {
			let engine = try XCTUnwrap(Engine(count: 2000, seed: 9))
			engine.morph(to: try XCTUnwrap(engine.prepare(ring(2000))))
			for _ in 0..<120 { engine.step(1.0 / 60) }
			engine.scatter()
			for _ in 0..<60 { engine.step(1.0 / 60) }
			return positions(engine)
		}
		XCTAssertEqual(try run(), try run())
	}

	func testBadInputIsRefused() throws {
		XCTAssertNil(Engine(count: 0))
		XCTAssertNil(Engine(count: -1))
		let engine = try XCTUnwrap(Engine(count: 100))
		XCTAssertNil(engine.prepare([]))
		XCTAssertNil(engine.prepare([SIMD3(.nan, 0, 0)]))
		XCTAssertNil(engine.prepare(ring(10), spin: [1]))
		XCTAssertNil(engine.prepare(ring(10), heat: [1]))
		XCTAssertNotNil(engine.prepare(ring(10), heat: Array(repeating: 0.5, count: 10)))
		let other = try XCTUnwrap(Engine(count: 200))
		XCTAssertFalse(other.morph(to: try XCTUnwrap(engine.prepare(ring(10)))))
		engine.active = 0
		XCTAssertEqual(engine.active, 1)
	}
}
