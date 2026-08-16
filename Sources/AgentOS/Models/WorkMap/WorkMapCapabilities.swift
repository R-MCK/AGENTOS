import Foundation

struct WorkMapCapabilities: Equatable, Sendable {
    let canSearch: Bool
    let canClearFilters: Bool
    let canZoom: Bool
    let canFollow: Bool
    let canFocus: Bool
    let canPin: Bool
    let canReset: Bool

    static func derive(
        mode: WorkMapSceneMode,
        selectedNode: WorkMapNode?,
        positionedNodeIDs: Set<WorkMapNodeID>,
        hasActiveFilters: Bool,
        canResetLayout: Bool,
        localFocusNodeID: WorkMapNodeID?
    ) -> Self {
        let hasPositionedSelection = selectedNode.map { positionedNodeIDs.contains($0.id) } == true
        let canFocus = selectedNode.map { node in
            let validMode = mode == .constellation ? node.kind == .project : true
            return validMode && hasPositionedSelection && localFocusNodeID != node.id
        } ?? false
        return Self(
            canSearch: true,
            canClearFilters: hasActiveFilters,
            canZoom: true,
            canFollow: hasPositionedSelection,
            canFocus: canFocus,
            canPin: hasPositionedSelection,
            canReset: canResetLayout
        )
    }
}
