// swift-tools-version: 5.9
import PackageDescription

let package = Package(
	name: "FParticles",
	products: [
		.library(name: "FParticles", targets: ["FParticles"]),
		.library(name: "CFParticles", targets: ["CFParticles"]),
	],
	targets: [
		.target(name: "CFParticles", path: "core", publicHeadersPath: "include"),
		.target(name: "FParticles", dependencies: ["CFParticles"], path: "swift/FParticles"),
		.testTarget(name: "FParticlesTests", dependencies: ["FParticles"], path: "swift/Tests"),
	]
)
