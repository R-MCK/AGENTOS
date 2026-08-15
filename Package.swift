// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "AgentOS",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "AgentOS", targets: ["AgentOS"])
    ],
    targets: [
        .executableTarget(name: "AgentOS"),
        .testTarget(name: "AgentOSTests", dependencies: ["AgentOS"])
    ]
)
