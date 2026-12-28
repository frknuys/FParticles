import CFParticles

/// Settings of motion and heat. Meanings: core/include/fparticles.h.
public typealias Tuning = fp_tuning

extension fp_tuning {
	/// The default settings of the core.
	public static var standard: fp_tuning {
		var tuning = fp_tuning()
		fp_tuning_default(&tuning)
		return tuning
	}
}

/// Computes the position and heat of particles; draws nothing.
///
/// Units: 1 = roughly half the size of the shape. Center (0, 0), x right, y down, z toward the viewer.
/// Use an engine from one thread at a time.
public final class Engine {
	/// A prepared shape. Works with any engine that has the same number of particles.
	public final class Shape {
		fileprivate let raw: OpaquePointer
		fileprivate init(_ raw: OpaquePointer) { self.raw = raw }
		deinit { fp_shape_destroy(raw) }
	}

	private let raw: OpaquePointer

	public var tuning = Tuning.standard {
		didSet { fp_set_tuning(raw, &tuning) }
	}

	/// false: hot particles are clever. true: cold particles are clever.
	public var inverse = false {
		didSet { fp_set_inverse(raw, inverse ? 1 : 0) }
	}

	/// Same seed, same swarm. nil if count is outside 1...16_000_000 or memory runs out.
	public init?(count: Int, seed: UInt32 = 1) {
		guard let count = UInt32(exactly: count), let raw = fp_create(count, seed) else { return nil }
		self.raw = raw
	}

	deinit { fp_destroy(raw) }

	public var count: Int { Int(fp_count(raw)) }
	public var time: Double { fp_time(raw) }

	/// Number of particles processed. Lowering it thins the shape without breaking it.
	public var active: Int {
		get { Int(fp_active(raw)) }
		set { fp_set_active(raw, UInt32(min(max(newValue, 1), count))) }
	}

	/// x, y, z, heat (0..1) for every active particle. The memory belongs to the engine and is
	/// valid only inside the closure; copy it into a Metal buffer from there.
	public func withParticles<Result>(_ body: (UnsafeBufferPointer<SIMD4<Float>>) throws -> Result) rethrows -> Result {
		let total = active
		return try fp_out(raw).withMemoryRebound(to: SIMD4<Float>.self, capacity: total) {
			try body(UnsafeBufferPointer(start: $0, count: total))
		}
	}

	/// Prepares points once; every morph after that is cheap. spin: rotation speed per point,
	/// radians/s. heat: natural heat per point, 0...1; if nil, crowded places are hot.
	/// Returns nil if there are no points, the counts differ, or a number is not finite.
	public func prepare(_ points: [SIMD3<Float>], spin: [Float]? = nil, heat: [Float]? = nil) -> Shape? {
		guard let total = UInt32(exactly: points.count), spin == nil || spin?.count == points.count,
			heat == nil || heat?.count == points.count else { return nil }
		let flat = points.flatMap { [$0.x, $0.y, $0.z] }
		return Engine.pass(spin) { spin in
			Engine.pass(heat) { heat in fp_shape_create(raw, flat, total, spin, heat) }
		}.map(Shape.init)
	}

	/// Hands an optional array to C: nil becomes NULL.
	private static func pass<Result>(_ values: [Float]?, _ body: (UnsafePointer<Float>?) -> Result) -> Result {
		guard let values else { return body(nil) }
		return values.withUnsafeBufferPointer { body($0.baseAddress) }
	}

	/// Morphs to a shape. Returns false if it was prepared for a different number of particles.
	@discardableResult
	public func morph(to shape: Shape) -> Bool { fp_morph(raw, shape.raw) != 0 }

	/// Lets go of the shape and turns to dust.
	public func scatter() { fp_scatter(raw) }

	/// Advances by dt seconds (counts as 1/30 at most).
	public func step(_ dt: Double) { fp_step(raw, dt) }

	/// Skips the motion; everyone takes their place (for a reduced-motion preference).
	public func settle() { fp_settle(raw) }

	/// Half the width and half the height of the visible area.
	public func setBounds(halfWidth: Double, halfHeight: Double) { fp_set_bounds(raw, halfWidth, halfHeight) }

	/// Pose of the shape: rotation around y, then x (radians), and scale.
	public func setTransform(yaw: Double, pitch: Double, scale: Double = 1) { fp_set_transform(raw, yaw, pitch, scale) }

	/// The engine's seeded random number, 0..1.
	public func random() -> Double { fp_random(raw) }
}
