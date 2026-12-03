/**
 * Unit tests for useDataTableOrchestrator
 *
 * Tests that the orchestrator is independently testable without mounting
 * VcDataTable. Uses a withSetup helper to provide Vue setup context
 * (required for watchers, lifecycle hooks, and inject calls within
 * sub-composables).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createApp, ref, computed, reactive, nextTick } from "vue";
import type { Ref } from "vue";
import { useDataTableOrchestrator } from "./useDataTableOrchestrator";
import type { VcDataTableOrchestratorOptions } from "./useDataTableOrchestrator";
import type { ColumnInstance } from "@ui/components/organisms/vc-data-table/utils/ColumnCollector";

// ============================================================================
// withSetup helper
// ============================================================================

function withSetup<T>(composable: () => T): { result: T; app: ReturnType<typeof createApp> } {
  let result!: T;
  const app = createApp({
    setup() {
      result = composable();
      return () => null;
    },
  });
  app.mount(document.createElement("div"));
  return { result, app };
}

// ============================================================================
// Test helpers
// ============================================================================

type TestItem = { id: string; name: string; [key: string]: unknown };

function buildOptions(
  overrides: Partial<VcDataTableOrchestratorOptions<TestItem>> = {},
): VcDataTableOrchestratorOptions<TestItem> {
  const _items = ref<TestItem[]>([]) as Ref<TestItem[]>;
  const visibleColumns = computed<ColumnInstance[]>(() => []);
  const declaredColumns = computed<ColumnInstance[]>(() => []);
  const dataDiscoveredColumns = computed<ColumnInstance[]>(() => []);
  const hiddenColumnIds = ref<Set<string>>(new Set());
  const shownDataDiscoveredColumnIds = ref<Set<string>>(new Set());
  const tableContainerRef = ref<HTMLElement | null>(null);

  const getItemKey = (item: TestItem, index: number): string => {
    return item.id ?? `row-${index}`;
  };

  const props = {
    items: [],
    dataKey: "id",
    selectionMode: undefined,
    isRowSelectable: undefined,
    selectAll: false,
    editMode: undefined,
    sortField: undefined,
    sortOrder: 0,
    sortMode: "single" as const,
    multiSortMeta: [],
    removableSort: false,
    striped: false,
    bordered: false,
    showGridlines: false,
    rowHover: true,
    size: "normal" as const,
    variant: "default" as const,
    resizableColumns: true,
    reorderableColumns: true,
    reorderableRows: false,
    showAllColumns: true,
    scrollable: false,
    scrollHeight: undefined,
    loading: false,
    expandedRows: [],
    expandedRowIcon: "lucide-chevron-down",
    collapsedRowIcon: "lucide-chevron-right",
    groupRowsBy: undefined,
    rowGroupMode: "subheader" as const,
    expandableRowGroups: false,
    expandedRowGroups: undefined,
    rowActionsMode: "inline" as const,
    maxQuickActions: 4,
    pullToRefresh: false,
    pullToRefreshText: undefined,
    totalCount: undefined,
    totalLabel: undefined,
    selectAllActive: undefined,
    addRow: undefined,
    validationRules: undefined,
    pagination: undefined,
    infiniteScroll: false,
    infiniteScrollDistance: 100,
    globalFilters: undefined,
    columnSwitcher: true as const,
    stateStorage: "local" as const,
    searchable: false,
    searchValue: undefined,
    searchPlaceholder: "Search...",
    emptyState: undefined,
    notFoundState: undefined,
    searchDebounce: 300,
    activeItemId: undefined,
  };

  const emit = vi.fn() as any;

  return {
    props,
    emit,
    visibleColumns,
    declaredColumns,
    dataDiscoveredColumns,
    hiddenColumnIds,
    shownDataDiscoveredColumnIds,
    getItemKey,
    tableContainerRef,
    ...overrides,
  } as VcDataTableOrchestratorOptions<TestItem>;
}

// ============================================================================
// Tests
// ============================================================================

describe("useDataTableOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns selection state with correct initial values", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result).toBeDefined();
      expect(result.selection).toBeDefined();
      // internalSelection should start as an empty array
      expect(result.selection.selected.value).toEqual([]);
      // No items selected, so allSelected / someSelected should be false
      expect(result.selection.isAllSelected.value).toBe(false);
      expect(result.selection.isPartiallySelected.value).toBe(false);
    } finally {
      app.unmount();
    }
  });

  it("returns sort state with reactive refs", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result.sort).toBeDefined();
      // getSortDirection and getSortIndex should be functions
      expect(typeof result.sort.getSortDirection).toBe("function");
      expect(typeof result.sort.getSortIndex).toBe("function");
      // handleSort should be a function
      expect(typeof result.sort.handleSort).toBe("function");
    } finally {
      app.unmount();
    }
  });

  it("handleSort emits sort event with correct shape", () => {
    const emit = vi.fn() as any;
    const options = buildOptions({ emit });
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      // handleSort takes a VcColumnProps object (which gets mapped to sortField via getSortField)
      const mockCol = { id: "name", field: "name", title: "Name" };
      result.handleSort(mockCol as any);

      // The "sort" event should have been emitted (wrapped in update:sortField/sortOrder calls)
      const sortCall = emit.mock.calls.find((call: [string, ...unknown[]]) => call[0] === "sort");
      expect(sortCall).toBeDefined();
      // Sort event payload should have sortField and sortOrder
      const payload = sortCall[1] as { sortField?: string; sortOrder?: number };
      expect(typeof payload).toBe("object");
    } finally {
      app.unmount();
    }
  });

  it("displayItems reflects input items array", () => {
    const testItems: TestItem[] = [
      { id: "1", name: "Alice" },
      { id: "2", name: "Bob" },
    ];
    const options = buildOptions({
      props: {
        ...buildOptions().props,
        items: testItems,
        reorderableRows: false,
      },
    });
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      // displayItems should return items as-is when no row reorder drag is active
      expect(result.displayItems.value).toEqual(testItems);
    } finally {
      app.unmount();
    }
  });

  it("effectiveSelectionMode returns undefined when no selection configured", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result.effectiveSelectionMode.value).toBeUndefined();
    } finally {
      app.unmount();
    }
  });

  it("effectiveSelectionMode returns props.selectionMode when set", () => {
    const options = buildOptions({
      props: {
        ...buildOptions().props,
        selectionMode: "multiple",
      },
    });
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result.effectiveSelectionMode.value).toBe("multiple");
    } finally {
      app.unmount();
    }
  });

  it("handleColumnVisibilityChange updates hiddenColumnIds", () => {
    const hiddenColumnIds = ref<Set<string>>(new Set());
    const shownDataDiscoveredColumnIds = ref<Set<string>>(new Set());
    const declaredColumns = computed<ColumnInstance[]>(() => [
      { instance: null as any, props: { id: "name", field: "name", title: "Name" } as any, slots: {} as any },
      { instance: null as any, props: { id: "email", field: "email", title: "Email" } as any, slots: {} as any },
    ]);

    const options = buildOptions({ hiddenColumnIds, shownDataDiscoveredColumnIds, declaredColumns });
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      // Hide "email" column — pass only "name" as visible
      result.handleColumnVisibilityChange(["name"]);
      expect(hiddenColumnIds.value.has("email")).toBe(true);
      expect(hiddenColumnIds.value.has("name")).toBe(false);
    } finally {
      app.unmount();
    }
  });

  it("safeColumns filters null/undefined entries", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      // With no columns defined, safeColumns should be an empty array (no nulls)
      expect(Array.isArray(result.safeColumns.value)).toBe(true);
      expect(result.safeColumns.value.every((col) => col != null && col.props != null)).toBe(true);
    } finally {
      app.unmount();
    }
  });

  it("isInlineEditing is false when editMode is not inline and inlineEdit is not active", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result.isInlineEditing.value).toBe(false);
    } finally {
      app.unmount();
    }
  });

  it("computedVariant returns 'striped' when props.striped is true", () => {
    const options = buildOptions({
      props: {
        ...buildOptions().props,
        striped: true,
      },
    });
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      expect(result.computedVariant.value).toBe("striped");
    } finally {
      app.unmount();
    }
  });

  it("computedVariant prefers bordered and an explicit variant over striped", () => {
    const bordered = withSetup(() =>
      useDataTableOrchestrator<TestItem>(
        buildOptions({ props: { ...buildOptions().props, striped: true, bordered: true } }),
      ),
    );
    const variant = withSetup(() =>
      useDataTableOrchestrator<TestItem>(
        buildOptions({ props: { ...buildOptions().props, striped: true, variant: "bordered" } }),
      ),
    );

    try {
      expect(bordered.result.computedVariant.value).toBe("bordered");
      expect(variant.result.computedVariant.value).toBe("bordered");
    } finally {
      bordered.app.unmount();
      variant.app.unmount();
    }
  });

  it("emits the reloaded objects in update:selection after items are replaced", async () => {
    const options = buildOptions();
    options.props = reactive({
      ...options.props,
      items: [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ],
      selectionMode: "multiple",
    }) as typeof options.props;
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      result.selection.onSelectAll(true);
      await nextTick();

      const reloaded = [
        { id: "a", name: "A (renamed)" },
        { id: "b", name: "B" },
      ];
      options.props.items = reloaded;
      await nextTick();

      const selectionEmits = (options.emit as ReturnType<typeof vi.fn>).mock.calls.filter(
        ([event]) => event === "update:selection",
      );
      const last = selectionEmits.at(-1)![1] as TestItem[];
      expect(last.map((item) => item.name)).toEqual(["A (renamed)", "B"]);
    } finally {
      app.unmount();
    }
  });

  describe("cell editing", () => {
    const editableCol = { props: { id: "key", field: "key", editable: true }, slots: {} } as unknown as ColumnInstance;

    function cellEditOptions() {
      const options = buildOptions();
      options.props = reactive({
        ...options.props,
        editMode: "cell",
        items: [
          { id: "a", name: "A" },
          { id: "b", name: "B" },
          { id: "c", name: "C" },
        ],
      }) as typeof options.props;
      return options;
    }

    const emitted = (options: VcDataTableOrchestratorOptions<TestItem>, event: string) =>
      (options.emit as ReturnType<typeof vi.fn>).mock.calls.filter(([name]) => name === event);

    const clickIn = (columnId: string) => {
      const cell = document.createElement("td");
      cell.setAttribute("data-column-id", columnId);
      const input = document.createElement("span");
      cell.appendChild(input);
      const event = new MouseEvent("click");
      Object.defineProperty(event, "target", { value: input });
      return event;
    };

    it("does not report a row click when the click opens a cell editor", () => {
      const options = cellEditOptions();
      const readonlyCol = { props: { id: "name", field: "name" }, slots: {} } as unknown as ColumnInstance;
      options.visibleColumns = computed(() => [editableCol, readonlyCol]);
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));
      const [a] = options.props.items as TestItem[];

      try {
        result.handleCellClick(a, "key", 0, editableCol);
        result.handleRowClick(a, 0, clickIn("key"));
        expect(emitted(options, "row-click")).toHaveLength(0);

        // A read-only cell of the same row still opens the record
        result.handleRowClick(a, 0, clickIn("name"));
        expect(emitted(options, "row-click")).toHaveLength(1);
      } finally {
        app.unmount();
      }
    });

    it("does not report a row click when the clicked text was already swapped for the editor", () => {
      // In a browser the cell's click handler starts the edit, Vue re-renders before the row's
      // handler runs, and the clicked element leaves the document; only the event path still
      // holds the cell.
      const options = cellEditOptions();
      options.visibleColumns = computed(() => [editableCol]);
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));
      const [a] = options.props.items as TestItem[];
      const cell = document.createElement("td");
      cell.setAttribute("data-column-id", "key");
      const detached = document.createElement("span");
      const event = new MouseEvent("click");
      Object.defineProperty(event, "target", { value: detached });
      Object.defineProperty(event, "composedPath", { value: () => [detached, cell] });

      try {
        result.handleCellClick(a, "key", 0, editableCol);
        result.handleRowClick(a, 0, event);
        expect(emitted(options, "row-click")).toHaveLength(0);
      } finally {
        app.unmount();
      }
    });

    it("ignores a second complete or cancel for a cell that is already closed", () => {
      const options = cellEditOptions();
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));
      const [a, b] = options.props.items as TestItem[];

      try {
        // Escape: cancel, then the unmount focusout tries to complete.
        result.handleCellClick(a, "key", 0, editableCol);
        result.handleCellEditCancel(a, "key", 0);
        result.handleCellEditComplete(a, "key", 0, "A");
        // Enter: complete, then the unmount focusout completes again.
        result.handleCellClick(b, "key", 1, editableCol);
        result.handleCellEditComplete(b, "key", 1, "B");
        result.handleCellEditComplete(b, "key", 1, "B");

        expect(emitted(options, "cell-edit-cancel")).toHaveLength(1);
        expect(emitted(options, "cell-edit-complete").map(([, e]) => e.index)).toEqual([1]);
      } finally {
        app.unmount();
      }
    });

    it("completes the open cell before starting another", () => {
      const options = cellEditOptions();
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));
      const [, b, c] = options.props.items as TestItem[];

      try {
        result.handleCellClick(b, "key", 1, editableCol);
        result.handleCellClick(c, "key", 2, editableCol);

        expect(emitted(options, "cell-edit-complete").map(([, e]) => e.index)).toEqual([1]);
        expect(result.editing.editingMeta.value[1]).toBeUndefined();
        expect(result.editing.isCellEditing(2, "key")).toBe(true);
      } finally {
        app.unmount();
      }
    });

    it("drops the open edit when items are replaced", async () => {
      const options = cellEditOptions();
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));
      const [, b] = options.props.items as TestItem[];

      try {
        result.handleCellClick(b, "key", 1, editableCol);
        options.props.items = (options.props.items as TestItem[]).slice(1);
        await nextTick();

        expect(result.editing.editingCell.value).toBeNull();
        expect(result.editing.editingMeta.value).toEqual({});
      } finally {
        app.unmount();
      }
    });
  });

  describe("cross-page select-all is opt-in (showSelectAllChoice gating)", () => {
    function multiSelectOptions() {
      const options = buildOptions();
      options.props.items = [
        { id: "a", name: "A" },
        { id: "b", name: "B" },
      ];
      options.props.selectionMode = "multiple";
      options.props.totalCount = 5; // more items than visible → choice would otherwise appear
      return options;
    }

    it("does NOT show the choice when selectAllActive is not bound (undefined)", () => {
      const options = multiSelectOptions();
      // selectAllActive defaults to undefined in buildOptions → feature off
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

      try {
        result.selection.onSelectAll(true); // select all visible rows
        expect(result.selection.isAllSelected.value).toBe(true);
        expect(result.selection.showSelectAllPrompt.value).toBe(false);
      } finally {
        app.unmount();
      }
    });

    it("shows the choice when selectAllActive is bound", () => {
      const options = multiSelectOptions();
      options.props.selectAllActive = false; // bound (defined) → feature opted in
      const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

      try {
        result.selection.onSelectAll(true);
        expect(result.selection.showSelectAllPrompt.value).toBe(true);
      } finally {
        app.unmount();
      }
    });
  });

  it("keeps hasActiveFilters in the return (drives the empty-state predicate)", () => {
    const options = buildOptions();
    const { result, app } = withSetup(() => useDataTableOrchestrator<TestItem>(options));

    try {
      const column = { props: { id: "name", filter: true } } as unknown as ColumnInstance;

      expect(result.hasActiveFilters.value).toBe(false);

      result.handleColumnFilterApply(column, { name: "abc" });

      expect(result.hasActiveFilters.value).toBe(true);
    } finally {
      app.unmount();
    }
  });
});
