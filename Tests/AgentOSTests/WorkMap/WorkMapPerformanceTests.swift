import XCTest
@testable import AgentOS

final class WorkMapPerformanceTests: XCTestCase {
    func testProjectionAndLayoutPerformance() {
        let snapshot = PreviewWorkMapFixture.performanceSnapshot(nodeCount: 250, edgeCount: 500)

        XCTAssertEqual(snapshot.nodes.count, 250)
        XCTAssertEqual(snapshot.edges.count, 500)

        measure {
            let projection = WorkMapProjectionBuilder.build(
                snapshot: snapshot,
                filter: .default,
                budget: .default,
                now: snapshot.generatedAt
            )
            XCTAssertEqual(projection.nodes.count, 250)
            XCTAssertEqual(projection.edges.count, 500)
            _ = StructuredLayoutEngine.canonicalLayout(for: projection, mode: .constellation, pins: [:])
        }
    }
}
