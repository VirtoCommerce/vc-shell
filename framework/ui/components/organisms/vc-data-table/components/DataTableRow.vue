<template>
  <div class="vc-data-table__row-wrapper">
    <!-- Group header (before main row, only for first item in group) -->
    <TableGroupRow
      v-if="groupingEnabled && isFirstInGroup"
      :group-key="groupKey ?? ''"
      :count="groupCount ?? 0"
      :expandable="expandableRowGroups"
      :expanded="isGroupRowExpanded"
      @toggle="handleGroupToggle"
    >
      <slot
        name="groupheader"
        :data="item"
        :index="index"
      >
        <span class="vc-data-table__group-label">{{ groupKey }}</span>
        <span class="vc-data-table__group-count">({{ groupCount }})</span>
      </slot>
    </TableGroupRow>

    <!-- Main row (hidden when group is collapsed) -->
    <TableRow
      v-if="!groupingEnabled || !expandableRowGroups || isGroupRowExpanded"
      :selected="isSelected"
      :active="isActive"
      :reorderable="reorderable"
      :show-drag-handle="showDragHandle"
      :index="index"
      :clickable="true"
      :actions-position="actionsPosition"
      :class="rowClass"
      @click="handleRowClick"
      @space-press="handleRowSpacePress"
      @mouseenter="handleRowMouseEnter"
      @mouseleave="handleRowMouseLeave"
    >
      <!-- Selection control (only if NOT defined via VcColumn) -->
      <!-- @click.stop prevents checkbox/radio click from bubbling to row-click -->
      <TableCell
        v-if="showSelectionCell"
        class="vc-data-table__selection-cell"
        :line-clamp="0"
        @click.stop
      >
        <TableCheckbox
          v-if="selectionMode === 'multiple'"
          :model-value="isSelected"
          :disabled="!isSelectable"
          @update:model-value="handleSelectionChange"
        />
        <VcRadioButton
          v-else
          :model-value="isSelected ?? false"
          :value="true"
          :disabled="!isSelectable"
          :aria-label="$t('COMPONENTS.ORGANISMS.VC_TABLE.SELECT_ROW')"
          @update:model-value="handleSelectionChange($event === true)"
        />
      </TableCell>

      <!-- Data cells -->
      <TableCell
        v-for="col in columns"
        :key="col.props.id"
        :column-id="col.props.id"
        :width="getColumnWidth(col.props)"
        :align="getCellAlign(col.props)"
        :cell-class="col.props.bodyClass"
        :line-clamp="col.props.lineClamp"
        :style="getCellStyle(col.props)"
        @click="handleCellClick(col)"
      >
        <DataTableCellRenderer
          :column="col"
          :item="item"
          :editing-row-data="editingRowData"
          :index="index"
          :is-cell-editing="isCellEditing(index, col.props.field || col.props.id)"
          :is-row-editing="isRowEditing || isInlineEditing"
          :is-selected="isSelected"
          :is-selectable="isSelectable"
          :is-expanded="isExpanded"
          :can-expand="expandable"
          :expanded-icon="expandedIcon"
          :collapsed-icon="collapsedIcon"
          :is-new-row="isNewRow"
          @selection-change="handleCellSelectionChange"
          @expand-toggle="handleExpandToggle"
          @row-edit="handleRowEdit"
          @row-save="handleRowSave"
          @row-cancel="handleRowCancel"
          @edit-complete="handleEditComplete(col.props.field || col.props.id, $event)"
          @edit-cancel="handleEditCancel(col.props.field || col.props.id)"
          @cell-value-change="handleCellValueChange(col.props.field || col.props.id, $event)"
        />
      </TableCell>

      <!-- Row Actions (hover-visible) - use named slot for proper positioning -->
      <template
        v-if="hasActions"
        #actions
      >
        <slot name="actions" />
      </template>
    </TableRow>

    <!-- Expansion row (immediately after parent row, also hidden when group is collapsed) -->
    <div
      v-if="expandable && isExpanded && (!groupingEnabled || !expandableRowGroups || isGroupRowExpanded)"
      class="vc-data-table__expansion-row"
    >
      <div class="vc-data-table__expansion-content">
        <slot name="expansion" />
      </div>
    </div>

    <!-- Group footer (after last row in group) -->
    <div
      v-if="groupingEnabled && isLastInGroup && $slots.groupfooter && (!expandableRowGroups || isGroupRowExpanded)"
      class="vc-data-table__group-footer"
    >
      <slot
        name="groupfooter"
        :data="item"
        :index="index"
      />
    </div>
  </div>
</template>

<script setup lang="ts" generic="T extends Record<string, any>">
/**
 * Row rendering for VcDataTable — one component for grouped and non-grouped rows.
 * Covers selection, cell rendering, the row-actions slot, reorder handles, expansion,
 * inline editing and group header/footer.
 */
import type { ColumnInstance } from "@ui/components/organisms/vc-data-table/utils/ColumnCollector";
import type { VcColumnProps } from "@ui/components/organisms/vc-data-table/types";
import TableRow from "@ui/components/organisms/vc-data-table/components/TableRow.vue";
import TableCell from "@ui/components/organisms/vc-data-table/components/TableCell.vue";
import TableCheckbox from "@ui/components/organisms/vc-data-table/components/TableCheckbox.vue";
import TableGroupRow from "@ui/components/organisms/vc-data-table/components/TableGroupRow.vue";
import DataTableCellRenderer from "@ui/components/organisms/vc-data-table/components/DataTableCellRenderer.vue";
import { VcRadioButton } from "@ui/components/molecules/vc-radio-button";

// Props interface
const props = defineProps<{
  /** Row data item */
  item: T;
  /** Row index in the data array */
  index: number;
  /** Column instances from ColumnCollector */
  columns: ColumnInstance[];

  // === Selection ===
  /** Whether this row is selected */
  isSelected?: boolean;
  /** Whether this row is the active (highlighted) row */
  isActive?: boolean;
  /** Whether this row can be selected */
  isSelectable?: boolean;
  /** Selection mode: 'single' or 'multiple' */
  selectionMode?: "single" | "multiple";
  /** Whether to show selection cell (checkbox/radio) */
  showSelectionCell?: boolean;

  // === Reorder ===
  /** Whether row reordering is enabled */
  reorderable?: boolean;
  /** Whether to show drag handle icon */
  showDragHandle?: boolean;

  // === Expansion ===
  /** Whether row expansion is enabled */
  expandable?: boolean;
  /** Whether this row is expanded */
  isExpanded?: boolean;
  /** Icon for expanded state */
  expandedIcon?: string;
  /** Icon for collapsed state */
  collapsedIcon?: string;

  // === Editing ===
  /** Row data for editing (copy from editingMeta, or same as item if not editing) */
  editingRowData: T;
  /** Whether this row is currently being edited */
  isRowEditing?: boolean;
  /** Whether inline editing mode is active for the table */
  isInlineEditing?: boolean;
  /** Function to check if a specific cell is being edited */
  isCellEditing: (rowIndex: number, field: string) => boolean;
  /** Whether this row is newly added (for eager validation) */
  isNewRow?: boolean;

  // === Actions ===
  /** Whether this row has actions to display */
  hasActions?: boolean;
  /** Position of row actions: overlay (absolute) or column (fixed zone) */
  actionsPosition?: "overlay" | "column";

  // === Column helpers ===
  /** Function to get effective column width */
  getColumnWidth: (colProps: VcColumnProps) => string | undefined;
  /** Function to get cell alignment */
  getCellAlign: (colProps: VcColumnProps) => "start" | "center" | "end" | undefined;
  /** Function to get cell style */
  getCellStyle: (colProps: VcColumnProps) => Record<string, string> | object | undefined;

  // === Custom class ===
  /** Additional row classes (e.g., for dragging state, user-provided rowClass) */
  rowClass?: string | Record<string, boolean> | (string | Record<string, boolean> | undefined)[];

  // === Grouping ===
  /** Whether grouping is enabled */
  groupingEnabled?: boolean;
  /** Group key for this row */
  groupKey?: string;
  /** Whether this row is the first in its group */
  isFirstInGroup?: boolean;
  /** Whether this row is the last in its group */
  isLastInGroup?: boolean;
  /** Number of items in the group (only meaningful for first item) */
  groupCount?: number;
  /** Whether row groups are expandable */
  expandableRowGroups?: boolean;
  /** Whether this row's group is currently expanded */
  isGroupRowExpanded?: boolean;
}>();

// Emits
const emit = defineEmits<{
  /** Row clicked */
  click: [event: MouseEvent];
  /** Mouse entered row */
  mouseenter: [index: number];
  /** Mouse left row */
  mouseleave: [];
  /** Selection changed (from selection cell) */
  "selection-change": [value?: boolean];
  /** Expand/collapse toggled */
  "expand-toggle": [event: Event];
  /** Row edit started */
  "row-edit": [];
  /** Row edit saved */
  "row-save": [];
  /** Row edit cancelled */
  "row-cancel": [];
  /** Cell edit completed */
  "edit-complete": [field: string, value: unknown];
  /** Cell edit cancelled */
  "edit-cancel": [field: string];
  /** Cell value changed during editing */
  "cell-value-change": [field: string, value: unknown];
  /** Cell clicked */
  "cell-click": [col: ColumnInstance];
  /** Group expansion toggled */
  "group-toggle": [event: Event];
}>();

// Event handlers

// A click on a selection control, or on a control inside a cell (button, link, field, switch),
// is not a click on the row.
const NOT_A_ROW_CLICK =
  ".vc-data-table__selection-cell, .vc-table-composition__checkbox, .vc-radio-button, " +
  "button, a[href], input, select, textarea, label, [role='button'], [role='link'], [role='switch'], " +
  "[role='checkbox'], [role='menuitem'], [contenteditable='true']";

const ancestors = (el: Element | null): Element[] => {
  const list: Element[] = [];
  for (let node = el; node; node = node.parentElement) list.push(node);
  return list;
};

const handleRowClick = (event: MouseEvent) => {
  const row = event.currentTarget as Element | null;
  // From the event path: the clicked element may already be re-rendered away by the time the row hears it
  const path = event.composedPath?.() ?? [];
  const nodes: EventTarget[] = path.length ? path : ancestors(event.target as Element | null);
  for (const node of nodes) {
    if (node === row) break;
    // the built-in link cell has no action of its own: a click on it still opens the row
    if (node instanceof Element && node.matches(NOT_A_ROW_CLICK) && !node.matches(".vc-table-cell-link")) return;
  }
  emit("click", event);
};

const handleRowSpacePress = (_event: KeyboardEvent) => {
  // Space routes to selection toggle only — never triggers row click / blade navigation
  if (props.selectionMode === "multiple" && props.showSelectionCell) {
    emit("selection-change", !props.isSelected);
  }
};

const handleRowMouseEnter = () => {
  emit("mouseenter", props.index);
};

const handleRowMouseLeave = () => {
  emit("mouseleave");
};

const handleSelectionChange = (value?: boolean) => {
  emit("selection-change", value);
};

const handleCellSelectionChange = (value: boolean) => {
  emit("selection-change", value);
};

const handleExpandToggle = (event: Event) => {
  emit("expand-toggle", event);
};

const handleRowEdit = () => {
  emit("row-edit");
};

const handleRowSave = () => {
  emit("row-save");
};

const handleRowCancel = () => {
  emit("row-cancel");
};

const handleEditComplete = (field: string, value: unknown) => {
  emit("edit-complete", field, value);
};

const handleEditCancel = (field: string) => {
  emit("edit-cancel", field);
};

const handleCellValueChange = (field: string, value: unknown) => {
  emit("cell-value-change", field, value);
};

const handleCellClick = (col: ColumnInstance) => {
  emit("cell-click", col);
};

const handleGroupToggle = (event: Event) => {
  emit("group-toggle", event);
};
</script>
