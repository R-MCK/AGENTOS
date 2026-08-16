import SwiftUI

struct ContentView: View {
    let store: AgentOSStore
    private let launchArguments: [String]

    @SceneStorage("agentos.selectedSection") private var selectedSectionRaw = AppSection.overview.rawValue
    @State private var showingNewTask = false

    init(store: AgentOSStore, arguments: [String] = ProcessInfo.processInfo.arguments) {
        self.store = store
        launchArguments = arguments
    }

    private var selection: Binding<AppSection?> {
        Binding(
            get: { AppSection(rawValue: selectedSectionRaw) ?? .overview },
            set: { selectedSectionRaw = ($0 ?? .overview).rawValue }
        )
    }

    private var selectedSection: AppSection {
        AppSection(rawValue: selectedSectionRaw) ?? .overview
    }

    var body: some View {
        NavigationSplitView {
            SidebarView(selection: selection, store: store)
                .navigationSplitViewColumnWidth(min: 190, ideal: 220, max: 260)
        } detail: {
            destinationView
                .navigationTitle(selectedSection.title)
                .toolbar {
                    if selectedSection.allowsTaskCreation {
                        ToolbarItem(placement: .primaryAction) {
                            Button {
                                showingNewTask = true
                            } label: {
                                Label("New Task", systemImage: "plus")
                            }
                            .keyboardShortcut("n", modifiers: [.command])
                            .help("Create a new task (⌘N)")
                        }
                    }
                }
        }
        .navigationSplitViewStyle(.balanced)
        .sheet(isPresented: taskCreationPresentation) {
            NewTaskSheet(store: store)
        }
        .onChange(of: selectedSection) { _, section in
            if !section.allowsTaskCreation {
                showingNewTask = false
            }
        }
        .onAppear {
            if let requestedSection = WorkMapPreviewLaunchConfiguration.requestedAppSection(arguments: launchArguments) {
                selectedSectionRaw = requestedSection.rawValue
            }
        }
    }

    @ViewBuilder
    private var destinationView: some View {
        switch selectedSection {
        case .overview:
            DashboardView(store: store, navigate: navigate)
        case .workMap:
            WorkMapView()
        case .inbox:
            InboxView(store: store)
        case .tasks:
            TaskWorkspaceView(store: store)
        case .runners:
            RunnersView(runners: store.runners)
        case .projects:
            ProjectsView(projects: store.projects)
        }
    }

    private func navigate(to section: AppSection) {
        selectedSectionRaw = section.rawValue
    }

    private var taskCreationPresentation: Binding<Bool> {
        Binding(
            get: { showingNewTask && selectedSection.allowsTaskCreation },
            set: { showingNewTask = $0 }
        )
    }
}
