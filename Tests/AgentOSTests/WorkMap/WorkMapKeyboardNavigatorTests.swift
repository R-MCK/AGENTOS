import Testing
@testable import AgentOS

@Suite("Work Map keyboard navigation")
struct WorkMapKeyboardNavigatorTests {
    @Test("Directional movement chooses the nearest connected node")
    func nearestConnected() {
        let positions: [WorkMapNodeID: WorkMapPoint] = [
            "selected": .init(x: 0, y: 0),
            "near": .init(x: 20, y: 100),
            "far": .init(x: 40, y: 0),
            "disconnected": .init(x: 5, y: 0)
        ]
        let edges = [edge("selected", "near"), edge("selected", "far")]

        #expect(
            WorkMapKeyboardNavigator.destination(
                from: "selected",
                direction: .right,
                positions: positions,
                edges: edges
            ) == "near"
        )
    }

    @Test("Equal directional distance breaks ties by stable ID")
    func stableTieBreak() {
        let positions: [WorkMapNodeID: WorkMapPoint] = [
            "selected": .init(x: 0, y: 0),
            "zeta": .init(x: 30, y: 0),
            "alpha": .init(x: 30, y: 999)
        ]

        #expect(
            WorkMapKeyboardNavigator.destination(
                from: "selected",
                direction: .right,
                positions: positions,
                edges: [edge("selected", "zeta"), edge("alpha", "selected")]
            ) == "alpha"
        )
    }

    @Test("Only positive directional candidates participate")
    func positiveDistanceOnly() {
        let positions: [WorkMapNodeID: WorkMapPoint] = [
            "selected": .init(x: 10, y: 10),
            "behind": .init(x: 5, y: 10)
        ]

        #expect(
            WorkMapKeyboardNavigator.destination(
                from: "selected",
                direction: .right,
                positions: positions,
                edges: [edge("selected", "behind")]
            ) == nil
        )
    }

    @Test("Focus presentation visibly distinguishes following")
    func followPresentation() {
        #expect(WorkMapFollowPresentation.label(isFollowing: false) == "Follow")
        #expect(WorkMapFollowPresentation.label(isFollowing: true) == "Stop Following")
        #expect(WorkMapFollowPresentation.accessibilityValue(isFollowing: true) == "Following")
    }

    private func edge(_ source: WorkMapNodeID, _ target: WorkMapNodeID) -> WorkMapEdge {
        WorkMapEdge(
            id: .init(rawValue: "\(source.rawValue)->\(target.rawValue)"),
            sourceID: source,
            targetID: target,
            relationship: .contains,
            updatedAt: .distantPast
        )
    }
}
