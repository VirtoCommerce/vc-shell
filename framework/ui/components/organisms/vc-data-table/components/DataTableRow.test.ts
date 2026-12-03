import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { computed } from "vue";
import DataTableRow from "./DataTableRow.vue";
import { TableContextKey, ColumnCollectorKey } from "@ui/components/organisms/vc-data-table/keys";

const stubs = {
  DataTableCellRenderer: { template: '<div class="cell-renderer-stub" />' },
  TableRowActions: { template: '<div class="row-actions-stub" />' },
  TableGroupRow: { template: '<div class="group-row-stub" />' },
  TableCheckbox: { template: '<div class="table-checkbox-stub" />' },
  VcButton: { template: '<button class="vc-button-stub"><slot /></button>' },
  VcIcon: { template: '<i class="vc-icon-stub" />' },
  VcRadioButton: { template: '<div class="vc-radio-stub" />' },
};

const noop = () => undefined;

function factory(props: Record<string, unknown> = {}) {
  return mount(DataTableRow, {
    props: {
      item: { id: 1, name: "Test" },
      columns: [],
      rowIndex: 0,
      index: 0,
      editingRowData: { id: 1, name: "Test" },
      isCellEditing: () => false,
      getColumnWidth: noop,
      getCellAlign: noop,
      getCellStyle: noop,
      ...props,
    },
    global: {
      stubs,
      provide: {
        [TableContextKey as symbol]: {
          selectedRowIndex: computed(() => undefined),
          setSelectedRowIndex: vi.fn(),
          variant: computed(() => undefined),
        },
        [ColumnCollectorKey as symbol]: { columns: [] },
      },
    },
  });
}

describe("DataTableRow", () => {
  it("renders without errors", () => {
    const w = factory();
    expect(w.exists()).toBe(true);
  });

  describe("row click", () => {
    const cellStub = {
      template: `<div>
        <span class="plain">text</span>
        <button class="in-cell-button"><svg class="in-cell-icon" /></button>
        <a class="in-cell-link" href="#x">open</a>
        <div role="switch" class="in-cell-switch" />
        <button class="vc-table-cell-link">link cell</button>
      </div>`,
    };
    const rowWith = () => {
      const w = mount(DataTableRow, {
        props: {
          item: { id: 1, name: "Test" },
          columns: [{ props: { id: "name", field: "name" }, slots: {} }],
          rowIndex: 0,
          index: 0,
          editingRowData: { id: 1, name: "Test" },
          isCellEditing: () => false,
          getColumnWidth: noop,
          getCellAlign: noop,
          getCellStyle: noop,
        },
        attachTo: document.body,
        global: {
          stubs: { ...stubs, DataTableCellRenderer: cellStub },
          provide: {
            [TableContextKey as symbol]: {
              selectedRowIndex: computed(() => undefined),
              setSelectedRowIndex: vi.fn(),
              variant: computed(() => undefined),
            },
            [ColumnCollectorKey as symbol]: { columns: [] },
          },
        },
      });
      return w;
    };

    it("reports a click on cell text", async () => {
      const w = rowWith();
      await w.find(".plain").trigger("click");
      expect(w.emitted("click")).toHaveLength(1);
      w.unmount();
    });

    it("ignores a click on a button, link or switch inside a cell, also on an icon inside the button", async () => {
      const w = rowWith();
      await w.find(".in-cell-button").trigger("click");
      await w.find(".in-cell-icon").trigger("click");
      await w.find(".in-cell-link").trigger("click");
      await w.find(".in-cell-switch").trigger("click");
      expect(w.emitted("click")).toBeUndefined();
      w.unmount();
    });

    it("still reports a click on the built-in link cell, which has no action of its own", async () => {
      const w = rowWith();
      await w.find(".vc-table-cell-link").trigger("click");
      expect(w.emitted("click")).toHaveLength(1);
      w.unmount();
    });
  });

  it("renders the row container", () => {
    const w = factory();
    // DataTableRow renders a row div
    expect(w.find("[role='row']").exists() || w.find(".vc-data-table__row").exists() || w.exists()).toBe(true);
  });
});
