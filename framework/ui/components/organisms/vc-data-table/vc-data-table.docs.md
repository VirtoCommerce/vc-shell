---
title: VcDataTable
category: components
group: data-display
---

# VcDataTable

The flagship data table component for VirtoCommerce admin shell. VcDataTable provides a fully declarative, template-driven API for building interactive tables with sorting, selection, inline editing, filtering, pagination, column management, row reordering, and more.

Columns are defined as `<VcColumn>` child components -- no configuration objects, no render functions. Everything lives in the template.

```vue
<VcDataTable :items="products">
  <VcColumn id="name" field="name" title="Name" sortable />
  <VcColumn id="price" field="price" title="Price" type="money" />
</VcDataTable>
```

**Key facts:**

- 90 Storybook stories covering every feature permutation
- Automatic mobile card view on small screens
- State persistence (column widths, order, sort, filters) to localStorage/sessionStorage
- Full TypeScript generics -- `VcDataTable<Product>` propagates types to events and slots

## When to Use

| Scenario                                         | Component                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| Tabular data with sorting, selection, pagination | **VcDataTable**                                                      |
| Simple short list without table features         | `v-for` with custom markup                                           |
| Image/card grid layout                           | [VcGallery](../vc-gallery)                                           |
| Key-value detail display                         | [VcField](../../molecules/vc-field) or [VcCard](../../atoms/vc-card) |

Use VcDataTable whenever you need structured rows and columns with any combination of sorting, filtering, inline editing, or column management. **Do not use** VcDataTable for simple lists of 5-10 items that need no table features -- a plain `v-for` loop is lighter. For thumbnail/card grids, prefer VcGallery.

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Column Types](#column-types)
3. [Sorting](#sorting)
4. [Selection](#selection)
5. [Pagination](#pagination)
6. [Inline Editing](#inline-editing)
7. [Column Management](#column-management)
8. [Row Reorder](#row-reorder)
9. [Expandable Rows](#expandable-rows)
10. [Row Grouping](#row-grouping)
11. [Filters](#filters)
12. [Search Bar](#search-bar)
13. [Infinite Scroll](#infinite-scroll)
14. [State Persistence](#state-persistence)
15. [Row Actions](#row-actions)
16. [Mobile Card View](#mobile-card-view)
17. [Empty and Not-Found States](#empty-and-not-found-states)
18. [Add and Remove Rows](#add-and-remove-rows)
19. [VcColumn API Reference](#vccolumn-api-reference)
20. [VcDataTable Props Reference](#vcdatatable-props-reference)
21. [VcDataTable Events Reference](#vcdatatable-events-reference)
22. [VcDataTable Slots Reference](#vcdatatable-slots-reference)
23. [Recipes](#recipes)
24. [Common Mistakes](#common-mistakes)
25. [Related Components](#related-components)

---

## Quick Start

The simplest possible table -- pass an array and declare columns:

```vue
<template>
  <VcDataTable :items="products">
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
    />
    <VcColumn
      id="stock"
      field="stock"
      title="Stock"
      type="number"
    />
    <VcColumn
      id="status"
      field="status"
      title="Status"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { VcDataTable, VcColumn } from "@vc-shell/framework";

const products = ref([
  { id: "1", name: "Laptop", price: 1299.99, currency: "USD", stock: 45, status: "In Stock" },
  { id: "2", name: "Mouse", price: 49.99, currency: "USD", stock: 120, status: "In Stock" },
  { id: "3", name: "Monitor", price: 599.0, currency: "USD", stock: 0, status: "Out of Stock" },
]);
</script>
```

> **Note:** Each item must have a unique identifier field. The default is `id` -- override with the `data-key` prop if your field is named differently (e.g., `data-key="sku"`).

::storybook id="data-display-vcdatatable--basic"

---

## Column Types

VcColumn's `type` prop controls how cell values are formatted. All types render read-only by default -- add `editable` to enable inline editing.

### Text (default)

```vue
<VcColumn id="name" field="name" title="Name" />
<!-- or explicitly: type="text" -->
```

Renders the raw field value as text. Clamps to 2 lines by default (override with `:line-clamp="0"` for no clamp).

### Money

```vue
<VcColumn id="price" field="price" title="Price" type="money" />
```

Formats as currency. Reads the currency code from each row's `currency` field by default. Override with `currency-field`:

```vue
<VcColumn id="price" field="price" title="Price" type="money" currency-field="priceCurrency" />
```

### Number

```vue
<VcColumn id="stock" field="stock" title="Stock" type="number" />
```

### Date and Time

```vue
<!-- Date with the time under it -->
<VcColumn id="created" field="createdDate" title="Created" type="datetime" />

<!-- Relative time ("3 hours ago") -->
<VcColumn id="modified" field="modifiedDate" title="Modified" type="date-ago" />

<!-- Date only -->
<VcColumn id="birthday" field="birthDate" title="Birthday" type="date" format="DD.MM.YYYY" />

<!-- Time only -->
<VcColumn id="time" field="startTime" title="Start" type="time" />
```

`type="datetime"` shows the date on the first line and the time under it in a smaller, muted style, so it fits a narrow column. The tooltip has the full date and time with seconds. On mobile cards it is one line ("Nov 19, 2026, 10:18 AM"). A `format` keeps it on one line in that pattern. It follows the user's regional format and time zone when the host app passes `dateTimeFormat` to the framework (see [Date Utilities](../../../../core/utilities/date/date-utilities.docs.md)), and the browser's otherwise. `date` and `time` always use the browser's.

### Image

```vue
<VcColumn id="thumbnail" field="imgSrc" title="Image" type="image" width="60px" />
```

Renders a small thumbnail from the field's URL value.

### Link

```vue
<VcColumn id="url" field="websiteUrl" title="Website" type="link" />
```

Renders as a clickable anchor tag.

### HTML

```vue
<VcColumn id="description" field="descriptionHtml" title="Description" type="html" />
```

Renders raw HTML inside the cell. Use with caution -- ensure content is sanitized.

### Status Icon

```vue
<VcColumn id="status" field="isActive" title="Active" type="status-icon" />
```

Renders a colored status dot based on the field value.

### Custom Cell (via slot)

For any rendering not covered by built-in types, use the `#body` slot:

```vue
<VcColumn id="name" field="name" title="Product">
  <template #body="{ data }">
    <div class="tw-flex tw-items-center tw-gap-2">
      <img :src="data.imgSrc" class="tw-w-8 tw-h-8 tw-rounded" />
      <span class="tw-font-semibold">{{ data.name }}</span>
    </div>
  </template>
</VcColumn>
```

### Custom Cell Types

A `#body` slot covers one-off formatting. When the same rendering should apply
to a column `type` across every table in the app, register a cell component
instead. Registration is global and reactive — already-mounted tables pick the
new component up.

```ts
// src/cells/register.ts — imported once from your app entry point
import { useCellRegistry } from "@vc-shell/framework";
import CellRating from "./CellRating.vue";

const { register } = useCellRegistry();

register({
  type: "rating",
  component: CellRating,
  config: { editable: false },
});
```

```vue
<VcColumn id="rating" field="rating" title="Rating" type="rating" />
```

The cell component receives a `value` prop holding the resolved field value.
When `config.editable` is `true`, it also receives `editable`, `label`,
`fieldName`, `fieldId`, `rules` and `rowIndex` while the row is being edited —
mirror `CellDefault.vue` for that contract.

Registering an existing type replaces the built-in for the whole app:

```ts
register({ type: "money", component: MyMoneyCell, config: { editable: true } });
```

The 12 built-ins are registered by `registerBuiltinCells()`, which runs once
when the table's cell renderer module is loaded — that is, as soon as anything
imports `VcDataTable`. Because ES modules finish evaluating before the module
that imported them runs, that always happens before your own registration code,
and `register()` is last-write-wins — so a type you register replaces the
built-in. `registerBuiltinCells()` itself skips types that are already present,
which keeps it idempotent and stops it clobbering a registration that did manage
to land first (for instance when the table is loaded through a dynamic
`import()`). `BUILTIN_CELL_TYPES` lists the names that are taken.

A `type` that resolves to nothing falls back to `CellDefault`, which renders the
raw value. Custom names are allowed, so a misspelt built-in is not a type error;
in development builds an unresolved type logs a warning naming the type.

#### Cell registry API

| Member               | Signature                                         | Description                                              |
| -------------------- | ------------------------------------------------- | -------------------------------------------------------- |
| `register`           | `(registration: CellRegistration) => void`        | Register or replace a cell type.                         |
| `get`                | `(type: string) => CellRegistration \| undefined` | Look up a registration.                                  |
| `has`                | `(type: string) => boolean`                       | Whether a type is registered.                            |
| `getRegisteredTypes` | `() => string[]`                                  | All registered type names.                               |
| `unregister`         | `(type: string) => boolean`                       | Remove a type. Returns `false` if it was not registered. |
| `clear`              | `() => void`                                      | Remove every registration, including the built-ins.      |

Two module-level exports come with it:

| Export                 | Signature             | Description                                                                                               |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------------------------- |
| `registerBuiltinCells` | `() => void`          | Register the 12 built-in cell types. Idempotent and non-destructive; called for you when the table loads. |
| `BUILTIN_CELL_TYPES`   | `readonly CellType[]` | The names of the 12 built-in types.                                                                       |

`CellRegistration` is `{ type: CellType | string; component: Component; config?: { editable?: boolean; additionalProps?: string[] } }`.

`clear()` empties the registry permanently — `registerBuiltinCells()` runs once
per module load, so it will not repopulate on its own. Call it again yourself if
you need the built-ins back.

`CellType` accepts the 12 built-in names with autocomplete plus any custom
string. `BuiltinCellType` is the narrow union of just the built-ins.

---

## Sorting

::storybook id="data-display-vcdatatable--with-sorting" height="500"

### Single Column Sort

Mark columns as sortable and bind the sort state:

```vue
<template>
  <VcDataTable
    :items="products"
    v-model:sort-field="sortField"
    v-model:sort-order="sortOrder"
    @sort="handleSort"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
      sortable
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
      sortable
    />
    <VcColumn
      id="stock"
      field="stock"
      title="Stock"
      type="number"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
const sortField = ref("name");
const sortOrder = ref<1 | -1 | 0>(1);

function handleSort(event: { sortField?: string; sortOrder?: number }) {
  // Fetch sorted data from backend
  fetchProducts({ sort: `${event.sortField}:${event.sortOrder === 1 ? "ASC" : "DESC"}` });
}
</script>
```

Clicking a sortable column header cycles: unsorted -> ascending -> descending.

### Removable Sort

Enabled by default: the sort cycle is 3-state (asc -> desc -> none), so users can remove sorting entirely. Set `:removable-sort="false"` to force the 2-state cycle (asc -> desc):

```vue
<VcDataTable :items="products" :removable-sort="false">
  <VcColumn id="name" field="name" title="Name" sortable />
</VcDataTable>
```

### Multi-Column Sort

Hold Shift and click additional columns to sort by multiple fields:

```vue
<VcDataTable :items="products" sort-mode="multiple" v-model:multi-sort-meta="multiSort" @sort="handleSort">
  <VcColumn id="category" field="category" title="Category" sortable />
  <VcColumn id="name" field="name" title="Name" sortable />
  <VcColumn id="price" field="price" title="Price" type="money" sortable />
</VcDataTable>
```

```ts
const multiSort = ref<SortMeta[]>([]);
// After user clicks: [{ field: "category", order: 1 }, { field: "price", order: -1 }]
```

### Custom Sort Field

When the backend sort field differs from the column id:

```vue
<VcColumn id="productName" field="name" title="Name" sortable sort-field="catalogProduct.name" />
```

---

## Selection

::storybook id="data-display-vcdatatable--with-selection" height="450"

### Multiple Selection (checkboxes)

```vue
<template>
  <VcDataTable
    :items="products"
    v-model:selection="selected"
    selection-mode="multiple"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
    />
  </VcDataTable>

  <p>{{ selected.length }} items selected</p>
</template>

<script setup lang="ts">
const selected = ref<Product[]>([]);
</script>
```

A checkbox column is automatically prepended. A "Select All" banner appears when all visible rows are checked.

### Single Selection (radio)

```vue
<VcDataTable :items="products" v-model:selection="selectedProduct" selection-mode="single">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

### Selection via VcColumn

For explicit control over checkbox column placement:

```vue
<VcDataTable :items="products" v-model:selection="selected">
  <VcColumn id="select" selection-mode="multiple" width="40px" />
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

### Disabling Selection on Specific Rows

```vue
<VcDataTable :items="products" v-model:selection="selected" selection-mode="multiple" :is-row-selectable="(item) => item.stock > 0">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

Out-of-stock rows will have a disabled (grayed-out) checkbox.

### Select All (across pages)

For server-side "select all" that includes items not currently visible:

```vue
<VcDataTable :items="products" v-model:selection="selected" v-model:select-all-active="allSelected" selection-mode="multiple" :total-count="totalCount" @select-all="handleSelectAll">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

> **Opt-in.** The "Select all N items" banner is shown only when you bind `selectAllActive` (via `v-model:selectAllActive` or a one-way `:selectAllActive`). Its default is `undefined`, so a table that passes `totalCount` only for pagination never surfaces the banner.

```ts
const allSelected = ref(false);

function handleSelectAll(event: { selected: boolean }) {
  if (event.selected) {
    // User wants ALL items selected (not just visible page)
    performBulkAction();
  }
}
```

---

## Pagination

```vue
<template>
  <VcDataTable
    :items="products"
    :pagination="{ currentPage: page, pages: totalPages }"
    :total-count="totalCount"
    @pagination-click="onPageChange"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
const page = ref(1);
const totalPages = ref(10);
const totalCount = ref(200);

function onPageChange(newPage: number) {
  page.value = newPage;
  fetchProducts({ page: newPage });
}
</script>
```

The pagination bar renders below the table with page numbers, and a "Showing X-Y of Z" counter on the left.

> **Tip:** Omit the `pagination` prop entirely to hide the pagination bar. Use `infinite-scroll` for infinite scrolling instead.

---

## Inline Editing

Three editing modes are available, set via the `edit-mode` prop.

On mobile the table renders cards. With `edit-mode="cell"` a tap on an editable field opens its editor (built-in or `#editor`) in the card; `edit-mode="inline"` shows the built-in editors in every card. `row` mode is desktop-only.

### Cell Editing

Click any editable cell to activate its editor. Press Enter or click away to commit, Escape to cancel.

```vue
<template>
  <VcDataTable
    :items="products"
    edit-mode="cell"
    @cell-edit-complete="onCellSave"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
      editable
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
      editable
    />
    <VcColumn
      id="stock"
      field="stock"
      title="Stock"
      type="number"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
function onCellSave(event: { data: Product; field: string; newValue: unknown; index: number }) {
  // event.data is the row, event.field is "name" or "price", event.newValue is the new value
  saveProduct(event.data);
}
</script>
```

### Row Editing

A row enters edit mode when the user clicks the edit button. All editable cells in that row become active simultaneously. Add a `rowEditor` column for save/cancel buttons.

```vue
<VcDataTable :items="products" edit-mode="row" @row-edit-save="onRowSave">
  <VcColumn id="name" field="name" title="Name" editable />
  <VcColumn id="price" field="price" title="Price" type="money" editable />
  <VcColumn id="stock" field="stock" title="Stock" type="number" editable />
  <VcColumn id="actions" :row-editor="true" title="" width="80px" />
</VcDataTable>
```

```ts
function onRowSave(event: { data: Product; newData: Product; index: number }) {
  // event.data = original, event.newData = edited copy
  Object.assign(event.data, event.newData);
  saveProduct(event.data);
}
```

### Bulk Inline Editing

All editable cells are active at once -- useful for price lists, inventory grids, or spreadsheet-like UIs.

```vue
<VcDataTable :items="products" edit-mode="inline" :validation-rules="validationRules" @edit-save="onBulkSave">
  <VcColumn id="name" field="name" title="Name" editable />
  <VcColumn id="price" field="price" title="Price" type="money" editable />
  <VcColumn id="stock" field="stock" title="Stock" type="number" editable />
</VcDataTable>
```

```ts
const validationRules = {
  name: (value: unknown) => (value ? true : "Name is required"),
  price: (value: unknown) => (Number(value) > 0 ? true : "Price must be positive"),
};

function onBulkSave(event: { changes: EditChange<Product>[] }) {
  // changes = [{ data: originalRow, newData: editedRow, index: number }]
  saveAllProducts(event.changes);
}
```

### Custom Editor Slot

For complex editors, use the `#editor` slot:

```vue
<VcColumn id="category" field="category" title="Category" editable>
  <template #editor="{ data, field }">
    <VcSelect v-model="data[field]" :options="categoryOptions" />
  </template>
</VcColumn>
```

The editor opens focused on its first focusable element. It closes on Enter, Escape, Tab out, or a click outside it; a click inside a popup the editor opened (linked by `aria-controls`, as VcSelect's dropdown is) keeps it open.

---

## Column Management

### Resize

Columns are resizable by default. Drag the right border of any column header to resize. Disable per-table:

```vue
<VcDataTable :items="products" :resizable-columns="false">
  ...
</VcDataTable>
```

Set per-column min/max constraints:

```vue
<VcColumn id="name" field="name" title="Name" min-width="100px" max-width="400px" />
```

### Reorder

Columns are reorderable by default. Drag a column header to a new position. Disable:

```vue
<VcDataTable :items="products" :reorderable-columns="false">
  ...
</VcDataTable>
```

### Column Width Model

VcDataTable uses a **weight-based engine** to compute exact pixel widths for every column deterministically, based on the container's available width.

**How it works:**

1. Developer declares initial widths via the `VcColumn` `width` prop (px, %, or omitted for auto).
2. At runtime, these declarations become proportional weights. The engine converts weights to exact pixel values by distributing `availableWidth` proportionally.
3. When a user resizes a column, only the weights change — the engine recomputes all pixel widths from the new weights on the next render.
4. Clicking **Reset columns** returns all columns to their declarative hints.

**`fitMode` prop** controls what happens to leftover space:

| Value             | Behavior                                                                      |
| ----------------- | ----------------------------------------------------------------------------- |
| `"gap"` (default) | A filler pseudo-element absorbs unused space at the right end.                |
| `"fit"`           | All column weights are normalized so columns fill the entire container width. |

**Width prop contract:**

| Declaration                      | Meaning                                                      |
| -------------------------------- | ------------------------------------------------------------ |
| `width="200"` or `width="200px"` | Initial 200 px hint                                          |
| `width="20%"`                    | Initial hint based on 20% of available width                 |
| `width` omitted                  | Auto — splits remaining space equally among all auto columns |

After initialization the column lives in the weight model. Container resizes recompute px values without changing weights.

**`minWidth` / `maxWidth`:**

- `minWidth` and `maxWidth` are enforced by the engine on every computation pass.
- Default `minWidth` is 40 px when not specified.
- In crisis (sum of all `minWidth` values exceeds available width), the engine squeezes columns below their minimums rather than breaking layout. A console warning is logged only if the shortage lasts beyond 500 ms, so a blade's opening animation does not trigger it.

### Column Switcher

A built-in panel lets users show/hide columns. Enabled by default when `column-switcher` is truthy.

```vue
<!-- Show all declared columns + auto-discovered keys from items -->
<VcDataTable :items="products" column-switcher>
  <VcColumn id="name" field="name" title="Name" />
  <VcColumn id="sku" field="sku" title="SKU" :visible="false" />
</VcDataTable>

<!-- Only show explicitly declared VcColumns (no auto-discovery) -->
<VcDataTable :items="products" column-switcher="defined">
  <VcColumn id="name" field="name" title="Name" />
  <VcColumn id="sku" field="sku" title="SKU" :visible="false" />
</VcDataTable>

<!-- Disable entirely -->
<VcDataTable :items="products" :column-switcher="false">
  ...
</VcDataTable>
```

Columns with `:visible="false"` are hidden initially but can be toggled on by the user via the column switcher.

### Blade-Responsive Columns

When a blade narrows (e.g., a second blade opens), only `alwaysVisible` columns are shown:

```vue
<VcDataTable :items="products" :show-all-columns="!isBladeNarrow">
  <VcColumn id="image" field="imgSrc" type="image" width="60px" :always-visible="true" />
  <VcColumn id="name" field="name" title="Name" :always-visible="true" />
  <VcColumn id="price" field="price" title="Price" type="money" />
  <VcColumn id="stock" field="stock" title="Stock" type="number" />
</VcDataTable>
```

When `show-all-columns` is `false`, only `image` and `name` remain visible.

---

## Row Reorder

Enable drag-and-drop row reordering. A grip handle appears on the left of each row (desktop) or card (mobile) whenever `reorderable-rows` is enabled, and dragging is initiated from that handle. Reorder works on both desktop and touch devices (powered by SortableJS):

```vue
<template>
  <VcDataTable
    :items="products"
    :reorderable-rows="true"
    @row-reorder="onReorder"
  >
    <VcColumn
      id="drag"
      :row-reorder="true"
      width="40px"
    />
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="priority"
      field="priority"
      title="Priority"
      type="number"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
function onReorder(event: { dragIndex: number; dropIndex: number; value: Product[] }) {
  // event.value is the full array in new order
  products.value = event.value;
  saveSortOrder(event.value);
}
</script>
```

> **Tip:** Setting `:reorderable-rows="true"` is enough — a grip handle is shown automatically and is the only drag affordance (so row clicks, mobile swipe actions, and long-press selection keep working). A dedicated `:row-reorder` VcColumn is optional and simply reserves an aligned column slot for the handle. On mobile, drag the handle to reorder cards.

---

## Expandable Rows

Show additional detail below a row when the user clicks the expand toggle:

```vue
<template>
  <VcDataTable
    :items="orders"
    v-model:expanded-rows="expandedRows"
  >
    <VcColumn
      id="expand"
      :expander="true"
      width="40px"
    />
    <VcColumn
      id="orderNumber"
      field="number"
      title="Order #"
    />
    <VcColumn
      id="total"
      field="total"
      title="Total"
      type="money"
    />

    <template #expansion="{ data }">
      <div class="tw-p-4">
        <h4 class="tw-font-semibold tw-mb-2">Order Items</h4>
        <ul>
          <li
            v-for="item in data.lineItems"
            :key="item.id"
          >
            {{ item.name }} x{{ item.quantity }} -- {{ item.price }}
          </li>
        </ul>
      </div>
    </template>
  </VcDataTable>
</template>

<script setup lang="ts">
const expandedRows = ref<Order[]>([]);
</script>
```

Customize expand/collapse icons:

```vue
<VcDataTable :items="orders" v-model:expanded-rows="expandedRows" expanded-row-icon="lucide-minus-circle" collapsed-row-icon="lucide-plus-circle">
  ...
</VcDataTable>
```

### Conditional expansion

Use `isRowExpandable` to control which rows show the expand toggle. Rows that fail the predicate cannot be expanded:

```vue
<template>
  <VcDataTable
    :items="orders"
    v-model:expanded-rows="expandedRows"
    :is-row-expandable="(order) => order.lineItems.length > 0"
  >
    <VcColumn
      id="expand"
      :expander="true"
      width="40px"
    />
    <VcColumn
      id="orderNumber"
      field="number"
      title="Order #"
    />

    <template #expansion="{ data }">
      <div class="tw-p-4">
        <p
          v-for="item in data.lineItems"
          :key="item.id"
        >
          {{ item.name }}
        </p>
      </div>
    </template>
  </VcDataTable>
</template>

<script setup lang="ts">
const expandedRows = ref<Order[]>([]);
</script>
```

### On mobile

Expandable rows work the same way in the mobile card view — no extra markup. The `expander` column itself is not rendered as a card field (special columns never are); instead each expandable card gets a chevron toggle on its right edge, and the `#expansion` slot renders inside the card, below the card body. Expansion state is shared with the desktop view, so `expanded-rows` behaves identically on both.

Two mobile-specific details:

- Tapping the chevron does not trigger `row-click`, so opening the details of a row and expanding it stay separate gestures.
- The card adds **no padding** around the expansion — the slot content owns its own spacing. Screen width is scarce on a phone, and slot content usually carries padding already, so anything added here would inset it twice.
- The expansion area scrolls horizontally when its content is wider than the card. Slot content laid out for desktop widths therefore stays reachable on a phone, though a layout that reflows for narrow screens reads better.

---

## Row Grouping

Group rows by a field value. Each group gets a subheader row.

```vue
<template>
  <VcDataTable
    :items="products"
    group-rows-by="category"
    :expandable-row-groups="true"
    v-model:expanded-row-groups="expandedGroups"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
    />

    <template #groupheader="{ data }">
      <strong>{{ data.category }}</strong> ({{ getCategoryCount(data.category) }} items)
    </template>

    <template #groupfooter="{ data }">
      <em>Subtotal: {{ getCategorySubtotal(data.category) }}</em>
    </template>
  </VcDataTable>
</template>

<script setup lang="ts">
const expandedGroups = ref<string[]>([]);
</script>
```

Set `:expandable-row-groups="false"` to show all groups expanded without collapse controls.

---

## Filters

### Declarative Column Filters

Add the `filter` prop to a VcColumn to render a filter control in its header.

**Text filter** -- simple text input:

```vue
<VcColumn id="name" field="name" title="Name" :filter="true" />

<!-- With custom backend field -->
<VcColumn id="name" field="name" title="Name" filter="catalogProduct.name" />
```

**Select filter** -- dropdown with predefined options:

```vue
<VcColumn
  id="status"
  field="status"
  title="Status"
  :filter="{
    options: [
      { value: 'active', label: 'Active' },
      { value: 'draft', label: 'Draft' },
      { value: 'archived', label: 'Archived' },
    ],
  }"
/>

<!-- Multi-select -->
<VcColumn
  id="tags"
  field="tags"
  title="Tags"
  :filter="{
    options: tagOptions,
    multiple: true,
  }"
/>
```

**Date range filter** -- start/end date pickers:

```vue
<VcColumn id="createdDate" field="createdDate" title="Created" type="datetime" :filter="{ range: ['startDate', 'endDate'] }" />
```

The `range` tuple specifies the two backend field names emitted in the `@filter` event payload.

### Listening to Filter Changes

```vue
<VcDataTable :items="products" @filter="handleFilter">
  <VcColumn id="status" field="status" title="Status" :filter="{ options: statusOptions }" />
  <VcColumn id="created" field="createdDate" title="Created" :filter="{ range: ['startDate', 'endDate'] }" />
</VcDataTable>
```

```ts
function handleFilter(event: { filters: Record<string, unknown> }) {
  // event.filters = { status: "active", startDate: "2025-01-01", endDate: "2025-12-31" }
  fetchProducts(event.filters);
}
```

### Custom Filter Template

For filter UI not covered by built-in types, use the `#filter` slot on VcColumn:

```vue
<VcColumn id="price" field="price" title="Price" :filter="true">
  <template #filter="{ value, updateValue, applyFilter, clearFilter }">
    <div class="tw-flex tw-gap-2">
      <input type="number" :value="value" @input="updateValue($event.target.value)" placeholder="Max price" />
      <button @click="applyFilter">Apply</button>
      <button @click="clearFilter">Clear</button>
    </div>
  </template>
</VcColumn>
```

### Global Filters

Filters not tied to a specific column -- displayed in a separate filter panel:

```vue
<VcDataTable
  :items="products"
  :global-filters="[
    {
      id: 'category',
      label: 'Category',
      filter: {
        options: [
          { value: 'electronics', label: 'Electronics' },
          { value: 'clothing', label: 'Clothing' },
        ],
        multiple: true,
      },
    },
    {
      id: 'dateRange',
      label: 'Date Range',
      filter: { range: ['fromDate', 'toDate'] },
    },
  ]"
  @filter="handleFilter"
>
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

A filter icon button appears in the toolbar. Clicking it opens the global filter panel. With [`search-bar`](#search-bar-opt-in) the same filters become chips and a Filters panel in the search bar; the `@filter` payload is the same.

### Combining Column and Global Filters

Column filters and global filters work together. The `@filter` event merges all active filter values into a single flat object:

```vue
<VcDataTable :items="products" :global-filters="globalFilters" @filter="handleFilter">
  <VcColumn id="name" field="name" title="Name" :filter="true" />
  <VcColumn id="status" field="status" title="Status" :filter="{ options: statusOptions }" />
</VcDataTable>
```

```ts
function handleFilter(event: { filters: Record<string, unknown> }) {
  // Merged: { name: "laptop", status: "active", category: ["electronics"] }
  fetchProducts(event.filters);
}
```

---

## Search Bar

```vue
<VcDataTable :items="products" searchable v-model:search-value="searchQuery" search-placeholder="Search products..." :search-debounce="300" @search="onSearch">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

```ts
const searchQuery = ref("");

function onSearch(value: string) {
  // Debounced -- fires 300ms after user stops typing
  fetchProducts({ keyword: value });
}
```

The search bar appears above the table. When `global-filters` are also set, the filter button renders beside the search input. Content of the `search-header-actions` slot renders in the same toolbar row.

### Search bar (opt-in)

Set `search-bar` to replace the search header with `VcSearchBar`: the search, applied filters as chips, a Filters panel, saved views, a filter status in the footer and an empty state that names what filtered the rows out. Without `search-bar` the table renders the classic header described above; the default may change in the next major version.

```vue
<VcDataTable :items="orders" :total-count="totalCount" :pagination="pagination" state-key="orders-list" searchable search-bar :global-filters="orderFilters" :search-views="orderViews" :unfiltered-count="allOrdersCount" @filter="onFilter" @search="onSearch">
  <template #search-header-actions>
    <VcButton icon="lucide-download" variant="outline" size="sm">Export</VcButton>
  </template>
  <VcColumn id="number" field="number" title="Number" />
</VcDataTable>
```

```ts
const orderViews: SearchBarView[] = [
  { id: "open", name: "Open orders", values: { status: ["New", "Processing"] }, default: true },
  { id: "paid", name: "Paid", values: { status: ["Paid"] } },
];
```

- **Header.** The bar sits in a header with the table's `--table-header-bg` and `--table-header-border`. Content of the `search-header-actions` slot sits at the end of the bar's row (see [Search bar slots](#search-bar-slots)).
- **Search.** Typing emits `update:searchValue` and `search` once per pause (`searchDebounce`), so a screen that loads on `v-model:search-value` does not load on every keystroke. A change that moves the search and the filters together ("Clear all", a typed `field:value` chip) emits `search` right before `filter`, not after the pause. The table owns the search text: `searchValue` from the parent shows in the bar.
- **Filters.** `global-filters` become the bar's fields. The `@filter` payload is the same flat object, merged with column filters; date ranges are split into their two fields. Column filters stay outside the bar: they are not counted, not shown as chips and not cleared by the bar.
- **Wide bar layout.** `search-bar-variant="inline"` (default) shows applied filters as chips in the row; `"summary"` shows the applied field names on the Filters button instead.
- **Counts.** `filter-counts` gives a result count per option value, per filter id (`{ status: { Paid: 12 } }`); the Filters panel shows them when given.
- **Views.** `search-views` are views from code; one may be the `default` the list opens on. The view selector sits next to the blade title. With a `state-key`, users save their own views in `localStorage` under `VC_SEARCHBAR_<STATE-KEY>`, separate from the column layout, also when `state-storage` is `"session"`. The search text is not part of a view.
- **Footer status.** Next to the range text the footer reads `filtered from 120 · 2 filters + search · Clear all` while bar filters or search are applied. "filtered from M" appears only when `unfiltered-count` is set; a footer under 520px shows just the filter part and "Clear all". "Clear all" clears the bar's filters and the search and selects the "All" view; column filters stay. The status shows only with `pagination`; on a phone the summary line under the bar shows it instead.
- **Empty state.** When the result is empty because of bar filters or search, the table names the reason ("No results match “acme” with 2 filters"), lists the applied filters as removable tags, and offers "Clear search" and "Clear filters". The `not-found` slot and `not-found-state` win over it.

### Search bar slots

With `search-bar`, two slots place custom content around the bar:

- `#header` renders above everything, full width. Put list-wide content here: breadcrumbs, a list/grid toggle, a title.
- `#search-header-actions` renders in the bar's row, after the Filters button, at its own width; the bar takes the rest and picks its mode from that width. On a phone the row is the search, the filter icon and the slot. Keep it to one or two buttons.

When you turn on `search-bar` for a screen that has wide content (breadcrumbs, several buttons) in `#search-header-actions`, move that content to `#header`. In development the table warns in the console once when the slot takes more than 40% of the row.

`#search-header-actions` gets the bar's status as slot props (`SearchBarSlotProps`); `#not-found` gets the same plus two actions (`SearchBarNotFoundSlotProps`). Without `search-bar` both slots get no props.

| Prop           | Type                                        | Description                                                                      |
| -------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `mode`         | `"wide" \| "medium" \| "narrow" \| "phone"` | The bar's width mode (wide from 720px, medium from 480px), `"phone"` on a phone. |
| `filtered`     | `boolean`                                   | Filters or search text applied.                                                  |
| `filterCount`  | `number`                                    | Number of bar filters with a value.                                              |
| `search`       | `string`                                    | The search text.                                                                 |
| `clearAll`     | `() => void`                                | Clears the filters and the search in one `@filter`.                              |
| `clearSearch`  | `() => void`                                | `#not-found` only. Clears the search, keeps the filters.                         |
| `clearFilters` | `() => void`                                | `#not-found` only. Clears the filters, keeps the search.                         |

```vue
<VcDataTable :items="orders" state-key="orders-list" searchable search-bar :global-filters="orderFilters">
  <template #header>
    <VcBreadcrumbs :items="breadcrumbs" />
  </template>
  <template #search-header-actions="{ mode }">
    <VcButton v-if="mode === 'narrow' || mode === 'phone'" icon="lucide-download" variant="outline" size="sm" aria-label="Export" />
    <VcButton v-else icon="lucide-download" variant="outline" size="sm">Export</VcButton>
  </template>
  <template #not-found="{ search, clearAll }">
    <p>Nothing matches "{{ search }}"</p>
    <VcButton size="sm" @click="clearAll">Clear all</VcButton>
  </template>
  <VcColumn id="number" field="number" title="Number" />
</VcDataTable>
```

### Filters and the view in the URL

With `search-bar` and a `state-key`, the applied filters are kept in the blade URL under `<state-key>_filters` and the current view under `<state-key>_view`, next to `<state-key>_sort`, `_search` and `_page` (see [URL query persistence](#url-query-persistence)). A copied link opens the screen with the same filters and view, and a reload keeps them. When the table opens with filters in the URL (or a default view), it emits `@filter` once before the screen's own `onMounted`, so a handler that keeps the filters in the screen's query lets the first load in `onMounted` use them, as it uses a search or sort restored in setup. Nothing is emitted when there is nothing to apply.

The table holds the bar's state: if the bar unmounts (no `searchable`, `global-filters` or `search-header-actions` left) and comes back, it shows the filters of the last `@filter` payload, with or without a `state-key`. Without a `state-key` nothing outlives the table.

- The value is compact and readable, for example `?orders_filters=status:Paid,New;created:7d;total:>=100`. The full format is in the VcSearchBar docs, "Filters and the View in the URL".
- Relative dates stay relative: `created:7d` always means the last 7 days from the day the link is opened.
- The search words are not part of `_filters`; `useTableSearch` keeps them in `_search`.
- A blade without a URL, a table outside a blade, or a table without `state-key` remembers no filters.

### Filters from other modules (`searchName`)

With `search-bar`, modules can add fields and views to a list with `registerExternalSearchFilters({ id, targetBlades, fields, views })`. By default the table's bar answers to the blade's name; set `search-name` to address it by another name (a table outside a blade, or two tables in one blade). A table without `search-bar` ignores these registrations (in development, `search-name` without `search-bar` logs a warning). Registered fields show the bar even on a table without `searchable` and `global-filters`.

### VcTableAdapter

Legacy `VcTableAdapter` screens keep the classic header. Pass `search-bar` to the adapter to get the bar: the legacy filters button and `search-header-actions` sit at the end of the bar's row, and with no `global-filters` the bar shows only the search.

### Your own bar

For full control over the bar's state, leave `searchable` and `global-filters` off and put your own `VcSearchBar` into the `#header` slot; load data from the bar's `v-model` or `@change` instead of the table's events:

```vue
<VcDataTable :items="orders" :loading="loading">
  <template #header>
    <VcSearchBar v-model="query" :fields="orderFields" storage-key="orders-list" @change="load" />
  </template>
  ...
</VcDataTable>
```

`VcSearchBar` also works on its own, on any blade or in any component, with or without a table.

---

## Infinite Scroll

Load more data as the user scrolls down:

```vue
<template>
  <VcDataTable
    :items="products"
    :infinite-scroll="true"
    :infinite-scroll-distance="150"
    :loading="loadingMore"
    scroll-height="500px"
    @load-more="loadNextPage"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
const page = ref(1);
const loadingMore = ref(false);

async function loadNextPage() {
  loadingMore.value = true;
  const nextProducts = await fetchProducts({ page: ++page.value });
  products.value.push(...nextProducts);
  loadingMore.value = false;
}
</script>
```

> **Note:** Set `scroll-height` to give the table a fixed height. Without it, the table grows to fit all items and the scroll event never fires.

---

## State Persistence

!!! tip "Use unique state keys"
Every table in your application must have a distinct `state-key`. Two tables sharing the same key will silently overwrite each other's persisted column widths, order, and hidden/shown column lists.

Persist column widths, column order, and column visibility across page reloads. Column layout is stored in `localStorage`/`sessionStorage` (keyed by `state-key`). Sort, search, and the current page are NOT persisted by the table itself -- use the state composables with a matching `stateKey` instead (see [URL query persistence](#url-query-persistence) below). Selection, column filters, and other transient state are session-scoped and are deliberately excluded from any persistence. With `search-bar`, the bar keeps saved views and the applied filters under the same key (see [Filters and the view in the URL](#filters-and-the-view-in-the-url)):

```vue
<VcDataTable :items="products" state-key="product-list">
  <VcColumn id="name" field="name" title="Name" sortable />
  <VcColumn id="price" field="price" title="Price" type="money" sortable />
</VcDataTable>
```

**Storage key format:** `VC_DATATABLE_PRODUCT-LIST` (uppercased `state-key`).

**Schema version:** The persisted state uses the **v2 schema**, which stores column weights, column order, hidden/shown column IDs, and a `userSized` flag. `containerWidth` is not stored because weights are container-independent — the engine recomputes pixel values from weights on every mount.

**`userSized` and declarative widths:** until the user actually resizes a column, weights are treated as _declarative_ — re-derived from the `VcColumn` `width`/`minWidth`/`maxWidth` props at the current container width on every recompute. This heals weights captured at a transient width (blades animate their `width` for ~300ms, so the first measurement often happens mid-animation) and means `width="60"` renders as 60px at any blade width. A mouse resize sets `userSized: true`: from then on the saved weights are the user's data — restored as-is and scaled proportionally when the blade width changes. Restored states without the flag (including states saved by older versions) stay declarative; column order and hidden/shown IDs are restored either way. **Reset columns** returns the table to the declarative mode.

If an older browser tab wrote **v1** state (pixel-based widths), it is automatically migrated to v2 on first load. No manual migration is needed.

Use sessionStorage instead of localStorage:

```vue
<VcDataTable :items="products" state-key="product-list" state-storage="session">
  ...
</VcDataTable>
```

Listen to state events:

```vue
<VcDataTable :items="products" state-key="product-list" @state-save="onStateSave" @state-restore="onStateRestore">
  ...
</VcDataTable>
```

> **Tip:** Each table in your application should have a unique `state-key`. If two tables share the same key, they will overwrite each other's persisted state.

### URL query persistence

Sort, search, and the current page are owned by the state composables, not by `VcDataTable`. The `state-key` prop on `VcDataTable` controls column-layout persistence (localStorage/sessionStorage) only.

To persist query state to the blade URL, use `useDataTableSort`, `useTableSearch`, and `useDataTablePagination` with a matching `stateKey`. Each composable restores its slice from the URL on creation and persists changes via `router.replace` (no history entries added).

- **Namespacing:** URL keys are prefixed with the `stateKey` value -- e.g. `?offers_list_sort=name:DESC&offers_list_search=foo&offers_list_page=2`. Use the same string for all three composables on a given page.
- **Keys:** `<stateKey>_sort` (`field:ASC` / `field:DESC`), `<stateKey>_search`, `<stateKey>_page` (1-based). With `search-bar`, the table's bar adds `<stateKey>_filters` and `<stateKey>_view` on its own when the table has the same `state-key` (see [Filters and the view in the URL](#filters-and-the-view-in-the-url)).
- **Scope:** sort, search, page and, with `search-bar`, the bar's filters and view. Column layout still uses localStorage/sessionStorage; column filters and selection are not persisted.

Canonical list-page pattern:

```vue
<script setup lang="ts">
import { ref, computed, watch, onMounted } from "vue";
import { useDataTableSort, useDataTablePagination, useTableSearch } from "@vc-shell/framework";

const STATE_KEY = "offers_list";

const { sortField, sortOrder, sortExpression } = useDataTableSort({
  stateKey: STATE_KEY,
  initialField: "createdDate",
  initialDirection: "DESC",
});
const { searchValue } = useTableSearch({ stateKey: STATE_KEY });

const searchResult = ref<{ results: Offer[]; totalCount: number }>();
const totalCount = computed(() => searchResult.value?.totalCount ?? 0);

const pagination = useDataTablePagination({
  stateKey: STATE_KEY,
  pageSize: 20,
  totalCount,
});

async function load() {
  searchResult.value = await api.searchOffers({
    sort: sortExpression.value,
    keyword: searchValue.value,
    skip: pagination.skip,
    take: pagination.pageSize,
  });
}

// The initial load reads the values already restored from the URL.
onMounted(() => load());

// Reset to page 1 when the search changes, BEFORE the reload watcher fires.
watch(searchValue, () => pagination.setPage(1));

// Reload whenever any query dimension changes.
watch([sortExpression, searchValue, () => pagination.skip], () => load());
</script>

<template>
  <VcDataTable
    :items="searchResult?.results ?? []"
    :total-count="pagination.totalCount"
    :pagination="pagination"
    v-model:sort-field="sortField"
    v-model:sort-order="sortOrder"
    v-model:search-value="searchValue"
    @pagination-click="pagination.goToPage"
    state-key="offers_list"
  >
    <VcColumn
      id="name"
      header="Name"
      sortable
    />
    <VcColumn
      id="createdDate"
      header="Created"
      sortable
    />
  </VcDataTable>
</template>
```

The `state-key` on `VcDataTable` here persists column layout to localStorage; the `stateKey` passed to the composables persists query state to the URL. Both use the same string value but serve different purposes.

!!! warning "Reset the page to 1 when the search changes"
`watch(searchValue, () => pagination.setPage(1))` is required, not optional. Without it, searching while on a later page leaves a stale `<stateKey>_page` in the URL. On the next reload the list requests that page of the **filtered** result set — `skip` overshoots the (smaller) result count and the table renders an empty "nothing found" state even though matches exist on page 1. Resetting to page 1 drops `_page` from the URL and keeps the `(search, page)` pair consistent. Apply the same reset whenever a filter changes.

!!! tip "Composable-owned pagination"
When `useDataTablePagination` lives inside a list composable (so `onPageChange` can drive the fetch), thread the `stateKey` through as a composable option (`useOffersList({ stateKey })`) instead of hard-coding it — the blade still owns the key. Make sure the **initial** load passes `skip: pagination.skip` so a restored page is applied on first paint.

---

## Row Actions

Per-row action buttons that appear on hover or in a dropdown menu.

### Inline Actions (default)

Quick action buttons appear on the right side of the row on hover. Extra actions overflow into a dropdown.

```vue
<VcDataTable :items="products" :row-actions="getActions" row-actions-mode="inline" :max-quick-actions="3" @row-action="onAction">
  <VcColumn id="name" field="name" title="Name" />
  <VcColumn id="price" field="price" title="Price" type="money" />
</VcDataTable>
```

```ts
function getActions(item: Product): TableAction[] {
  return [
    { id: "edit", title: "Edit", icon: "lucide-pencil", clickHandler: () => editProduct(item) },
    { id: "duplicate", title: "Duplicate", icon: "lucide-copy" },
    { id: "archive", title: "Archive", icon: "lucide-archive" },
    { id: "delete", title: "Delete", icon: "lucide-trash-2", variant: "danger" },
  ];
}

function onAction(event: { action: TableAction; item: Product; index: number }) {
  // Handle actions without clickHandler, or for centralized handling
}
```

### Dropdown Actions

All actions in a three-dot dropdown menu:

```vue
<VcDataTable :items="products" :row-actions="getActions" row-actions-mode="dropdown">
  ...
</VcDataTable>
```

### Fixed Actions Column

Render actions in a dedicated column (always visible, not overlay):

```vue
<VcDataTable :items="products" :row-actions="getActions" row-actions-position="column">
  ...
</VcDataTable>
```

### Conditional Actions

```ts
function getActions(item: Product): TableAction[] {
  return [
    { id: "edit", title: "Edit", icon: "lucide-pencil" },
    { id: "publish", title: "Publish", icon: "lucide-globe", hidden: item.status === "published" },
    { id: "delete", title: "Delete", icon: "lucide-trash-2", variant: "danger", disabled: item.isProtected },
  ];
}
```

---

## Mobile Card View

On mobile screens, VcDataTable automatically switches from a table to a card layout. Control how columns map to card regions with `mobile-role`:

```vue
<VcDataTable :items="products">
  <VcColumn id="image" field="imgSrc" type="image" mobile-role="image" width="60px" />
  <VcColumn id="name" field="name" title="Name" mobile-role="title" />
  <VcColumn id="price" field="price" title="Price" type="money" mobile-role="field" />
  <VcColumn id="stock" field="stock" title="Stock" type="number" mobile-role="field" />
  <VcColumn id="sku" field="sku" title="SKU" mobile-role="field" />
  <VcColumn id="weight" field="weight" title="Weight" mobile-role="field" />
  <VcColumn id="status" field="status" title="Status" mobile-role="status" />
</VcDataTable>
```

**Mobile roles:**

| Role       | Description                         | Max count |
| ---------- | ----------------------------------- | --------- |
| `"title"`  | Bold heading at the top of the card | 1         |
| `"image"`  | Thumbnail on the left side          | 1         |
| `"field"`  | Label + value pair in a 2x2 grid    | 4         |
| `"status"` | Badge/chip at the bottom            | Multiple  |

### Pull-to-Refresh (mobile)

```vue
<VcDataTable :items="products" :pull-to-refresh="true" :pull-to-refresh-text="{ pull: 'Pull down', release: 'Release to refresh', refreshing: 'Loading...' }" @pull-refresh="reload">
  ...
</VcDataTable>
```

### Mobile Swipe Actions

Row actions defined via the `row-actions` prop automatically appear as swipe actions on mobile cards.

---

## Empty and Not-Found States

### Via Props

```vue
<VcDataTable
  :items="products"
  :empty-state="{
    icon: 'lucide-package-open',
    title: 'No products yet',
    description: 'Add your first product to get started.',
    actionLabel: 'Add Product',
    actionHandler: () => openAddProductBlade(),
  }"
  :not-found-state="{
    icon: 'lucide-search-x',
    title: 'No results found',
    description: 'Try different search terms or clear filters.',
    actionLabel: 'Clear Search',
    actionHandler: () => clearSearch(),
  }"
>
  ...
</VcDataTable>
```

- **Empty state** shows when `items` is empty and no search/filters are active.
- **Not-found state** shows when `items` is empty AND a search query or filters are active.

### Via Slots (full customization)

```vue
<VcDataTable :items="products" searchable>
  <VcColumn id="name" field="name" title="Name" />

  <template #empty>
    <div class="tw-text-center tw-py-12">
      <img src="/empty-illustration.svg" class="tw-mx-auto tw-mb-4" />
      <h3>Your store is empty</h3>
      <VcButton @click="addProduct">Add First Product</VcButton>
    </div>
  </template>

  <template #not-found>
    <div class="tw-text-center tw-py-12">
      <p>Nothing matched your search.</p>
    </div>
  </template>
</VcDataTable>
```

---

## Add and Remove Rows

For inline editing mode, enable adding/removing rows directly in the table:

```vue
<template>
  <VcDataTable
    :items="products"
    edit-mode="inline"
    :add-row="{ enabled: true, position: 'header', label: 'Add Product', icon: 'lucide-plus' }"
    @row-add="onRowAdd"
    @row-remove="onRowRemove"
    @edit-save="onBulkSave"
  >
    <VcColumn
      id="name"
      field="name"
      title="Name"
      editable
    />
    <VcColumn
      id="price"
      field="price"
      title="Price"
      type="money"
      editable
    />
    <VcColumn
      id="stock"
      field="stock"
      title="Stock"
      type="number"
      editable
    />
  </VcDataTable>
</template>

<script setup lang="ts">
function onRowAdd(event: { defaults: Record<string, unknown>; cancel: () => void }) {
  // Optionally set default values for the new row
  event.defaults.price = 0;
  event.defaults.stock = 1;
  // Call event.cancel() to prevent the row from being added
}

function onRowRemove(event: { data: Product; index: number; cancel: () => void }) {
  if (event.data.isProtected) {
    event.cancel(); // Prevent deletion
  }
}
</script>
```

**Add button positions:**

| Position   | Description                                              |
| ---------- | -------------------------------------------------------- |
| `"header"` | Above the table body                                     |
| `"footer"` | Below the table body                                     |
| `"none"`   | No built-in button (trigger via external button or slot) |

---

## VcColumn API Reference

### Props

| Prop                | Type                                                           | Default         | Description                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                | `string`                                                       | **required**    | Unique column identifier. Must be unique within the table.                                                                                                   |
| `field`             | `string`                                                       | same as `id`    | Data field path to read from each row item.                                                                                                                  |
| `title`             | `string`                                                       | --              | Header text displayed in the column header.                                                                                                                  |
| `type`              | `CellType`                                                     | `"text"`        | Cell formatter: `"text"`, `"number"`, `"money"`, `"date"`, `"datetime"`, `"date-ago"`, `"time"`, `"image"`, `"link"`, `"html"`, `"status"`, `"status-icon"`. |
| `currencyField`     | `string`                                                       | `"currency"`    | Field to read currency code from (for `type="money"`).                                                                                                       |
| `format`            | `string`                                                       | --              | Date/number format string (e.g. `"DD.MM.YYYY"`).                                                                                                             |
| `width`             | `string \| number`                                             | --              | Column width in px or CSS value (e.g. `200`, `"150px"`).                                                                                                     |
| `minWidth`          | `string \| number`                                             | --              | Minimum column width during resize. When unset, the engine applies a 40px minimum.                                                                           |
| `maxWidth`          | `string \| number`                                             | --              | Maximum column width during resize.                                                                                                                          |
| `align`             | `"start" \| "center" \| "end"`                                 | --              | Cell text alignment.                                                                                                                                         |
| `headerAlign`       | `"start" \| "center" \| "end"`                                 | same as `align` | Header text alignment.                                                                                                                                       |
| `sortable`          | `boolean`                                                      | `false`         | Enable sorting on this column.                                                                                                                               |
| `sortField`         | `string`                                                       | same as `id`    | Backend field name used in sort events.                                                                                                                      |
| `filter`            | `ColumnFilterConfig`                                           | --              | Filter config: `true` (text), `"field"` (text with custom field), `{ options }` (select), `{ range }` (date range).                                          |
| `filterField`       | `string`                                                       | same as `id`    | Backend field name used in filter events.                                                                                                                    |
| `filterPlaceholder` | `string`                                                       | --              | Placeholder text for the filter input.                                                                                                                       |
| `visible`           | `boolean`                                                      | `true`          | Initial visibility. Hidden columns can be toggled via column switcher.                                                                                       |
| `alwaysVisible`     | `boolean`                                                      | `false`         | Keep visible when `showAllColumns=false` (blade narrows).                                                                                                    |
| `editable`          | `boolean`                                                      | `false`         | Enable inline editing for this column's cells.                                                                                                               |
| `rules`             | `Record<string, unknown>`                                      | --              | Validation rules for the editable cell.                                                                                                                      |
| `class`             | `string`                                                       | --              | CSS class applied to header and body cells.                                                                                                                  |
| `headerClass`       | `string`                                                       | --              | CSS class applied only to the header cell.                                                                                                                   |
| `bodyClass`         | `string`                                                       | --              | CSS class applied only to body cells.                                                                                                                        |
| `lineClamp`         | `number`                                                       | `2`             | Max lines to display before truncating. `0` = no clamp.                                                                                                      |
| `selectionMode`     | `"single" \| "multiple"`                                       | --              | Renders a selection checkbox/radio column.                                                                                                                   |
| `rowEditor`         | `boolean`                                                      | `false`         | Renders save/cancel buttons for row edit mode.                                                                                                               |
| `rowReorder`        | `boolean`                                                      | `false`         | Renders a drag handle for row reordering.                                                                                                                    |
| `expander`          | `boolean`                                                      | `false`         | Renders an expand/collapse toggle.                                                                                                                           |
| `mobileRole`        | `"title" \| "image" \| "field" \| "status"`                    | --              | Role in mobile card layout.                                                                                                                                  |
| `mobilePosition`    | `"top-left" \| "top-right" \| "bottom-left" \| "bottom-right"` | --              | Explicit grid position for the mobile card layout.                                                                                                           |
| `mobileVisible`     | `boolean`                                                      | `true`          | Whether column is visible on mobile.                                                                                                                         |

### Slots

| Slot      | Props                                                                              | Description                 |
| --------- | ---------------------------------------------------------------------------------- | --------------------------- |
| `#body`   | `{ data: T, field: string, index: number }`                                        | Custom cell rendering.      |
| `#editor` | `{ data: T, field: string, index: number, editorCallback: Function }`              | Custom inline editor.       |
| `#header` | `{ column: VcColumnProps }`                                                        | Custom header cell content. |
| `#filter` | `{ field, value, updateValue, applyFilter, clearFilter, startDate, endDate, ... }` | Custom filter UI.           |

---

## VcDataTable Props Reference

### Data

| Prop           | Type      | Default | Description                                     |
| -------------- | --------- | ------- | ----------------------------------------------- |
| `items`        | `T[]`     | `[]`    | Array of data items to display.                 |
| `dataKey`      | `string`  | `"id"`  | Field name used as unique row identifier.       |
| `loading`      | `boolean` | `false` | Show loading overlay.                           |
| `skeletonRows` | `number`  | --      | Number of skeleton rows during initial loading. |

### Selection

| Prop                 | Type                     | Default     | Description                                                                                                                                                                                                  |
| -------------------- | ------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `selection`          | `T \| T[]`               | --          | Selected item(s). Use with `v-model:selection`.                                                                                                                                                              |
| `selectionMode`      | `"single" \| "multiple"` | --          | Row selection mode.                                                                                                                                                                                          |
| `isRowSelectable`    | `(data: T) => boolean`   | --          | Per-row function to disable selection.                                                                                                                                                                       |
| `compareSelectionBy` | `"equals" \| "field"`    | --          | Compare items by deep equality or by `dataKey` field.                                                                                                                                                        |
| `selectAll`          | `boolean`                | `false`     | Enable "select all" header checkbox.                                                                                                                                                                         |
| `selectAllActive`    | `boolean`                | `undefined` | "Select all" (including non-visible items) active state. Binding it (e.g. `v-model:selectAllActive`) opts the table into the cross-page "Select all N items" banner; left unbound, the banner never appears. |
| `activeItemId`       | `string`                 | --          | ID of the highlighted row. Use with `v-model:activeItemId`.                                                                                                                                                  |

### Sorting

| Prop            | Type                     | Default    | Description                                                                |
| --------------- | ------------------------ | ---------- | -------------------------------------------------------------------------- |
| `sortField`     | `string`                 | --         | Currently sorted field. Use with `v-model:sortField`.                      |
| `sortOrder`     | `1 \| -1 \| 0`           | `0`        | Sort direction. Use with `v-model:sortOrder`.                              |
| `sortMode`      | `"single" \| "multiple"` | `"single"` | Single or multi-column sort.                                               |
| `multiSortMeta` | `SortMeta[]`             | `[]`       | Multi-sort metadata. Use with `v-model:multiSortMeta`.                     |
| `removableSort` | `boolean`                | `true`     | 3-state sort cycle (asc -> desc -> none). Set `false` for a 2-state cycle. |

### Editing

| Prop              | Type                                             | Default | Description                                             |
| ----------------- | ------------------------------------------------ | ------- | ------------------------------------------------------- |
| `editMode`        | `"cell" \| "row" \| "inline"`                    | --      | Inline editing mode.                                    |
| `editingRows`     | `T[]`                                            | --      | Currently editing rows. Use with `v-model:editingRows`. |
| `addRow`          | `AddRowConfig`                                   | --      | Add-row button configuration for inline edit mode.      |
| `validationRules` | `Record<string, (value, row) => string \| true>` | --      | Field-level validators for inline editing.              |

### Visual

| Prop            | Type                                   | Default     | Description                    |
| --------------- | -------------------------------------- | ----------- | ------------------------------ |
| `striped`       | `boolean`                              | `true`      | Alternate row backgrounds.     |
| `bordered`      | `boolean`                              | `false`     | Border around the table.       |
| `showGridlines` | `boolean`                              | `false`     | Grid lines between cells.      |
| `rowHover`      | `boolean`                              | `true`      | Highlight rows on hover.       |
| `size`          | `"small" \| "normal" \| "large"`       | `"normal"`  | Row density.                   |
| `variant`       | `"default" \| "striped" \| "bordered"` | `"default"` | Visual variant.                |
| `rowClass`      | `(data: T) => string \| object`        | --          | Per-row CSS class function.    |
| `rowStyle`      | `(data: T) => object`                  | --          | Per-row inline style function. |

### Column Management

| Prop                 | Type                             | Default | Description                                           |
| -------------------- | -------------------------------- | ------- | ----------------------------------------------------- |
| `resizableColumns`   | `boolean`                        | `true`  | Allow column resize by dragging header borders.       |
| `reorderableColumns` | `boolean`                        | `true`  | Allow column reorder by dragging headers.             |
| `showAllColumns`     | `boolean`                        | `true`  | When `false`, only `alwaysVisible` columns are shown. |
| `columnSwitcher`     | `boolean \| "auto" \| "defined"` | `true`  | Column visibility toggle panel.                       |

### Scrolling

| Prop                     | Type      | Default | Description                                             |
| ------------------------ | --------- | ------- | ------------------------------------------------------- |
| `scrollable`             | `boolean` | `false` | Enable scroll within the table container.               |
| `scrollHeight`           | `string`  | --      | Fixed height for the scroll container (e.g. `"400px"`). |
| `infiniteScroll`         | `boolean` | `false` | Enable infinite scroll.                                 |
| `infiniteScrollDistance` | `number`  | `100`   | Distance in px from bottom to trigger `@load-more`.     |

### Row Actions

| Prop                 | Type                         | Default     | Description                                 |
| -------------------- | ---------------------------- | ----------- | ------------------------------------------- |
| `rowActions`         | `(item: T) => TableAction[]` | --          | Per-row action items.                       |
| `rowActionsMode`     | `"inline" \| "dropdown"`     | `"inline"`  | Action display mode.                        |
| `rowActionsPosition` | `"overlay" \| "column"`      | `"overlay"` | Float over row or fixed column.             |
| `maxQuickActions`    | `number`                     | `4`         | Max quick actions before overflow dropdown. |

### Expandable Rows

| Prop               | Type                   | Default                  | Description                                     |
| ------------------ | ---------------------- | ------------------------ | ----------------------------------------------- |
| `expandedRows`     | `T[]`                  | `[]`                     | Expanded rows. Use with `v-model:expandedRows`. |
| `expandedRowIcon`  | `string`               | `"lucide-chevron-down"`  | Icon for expanded state.                        |
| `collapsedRowIcon` | `string`               | `"lucide-chevron-right"` | Icon for collapsed state.                       |
| `isRowExpandable`  | `(data: T) => boolean` | --                       | Per-row predicate to hide the expand toggle.    |

### Row Grouping

| Prop                  | Type                       | Default       | Description                                                |
| --------------------- | -------------------------- | ------------- | ---------------------------------------------------------- |
| `groupRowsBy`         | `string \| string[]`       | --            | Field(s) to group rows by.                                 |
| `rowGroupMode`        | `"subheader" \| "rowspan"` | `"subheader"` | Group display mode.                                        |
| `expandableRowGroups` | `boolean`                  | `false`       | Allow collapsing/expanding groups.                         |
| `expandedRowGroups`   | `string[]`                 | --            | Expanded group keys. Use with `v-model:expandedRowGroups`. |

### Pagination

| Prop         | Type                  | Default | Description                                                  |
| ------------ | --------------------- | ------- | ------------------------------------------------------------ |
| `pagination` | `DataTablePagination` | --      | `{ currentPage, pages, pageSize?, variant? }`. Omit to hide. |
| `totalCount` | `number`              | --      | Total item count (for "Showing X of Y" and select-all).      |
| `totalLabel` | `string`              | --      | Label for the total counter.                                 |

### Search

| Prop                | Type      | Default       | Description                                         |
| ------------------- | --------- | ------------- | --------------------------------------------------- |
| `searchable`        | `boolean` | `false`       | Show search bar.                                    |
| `searchValue`       | `string`  | --            | Search input value. Use with `v-model:searchValue`. |
| `searchPlaceholder` | `string`  | `"Search..."` | Placeholder text.                                   |
| `searchDebounce`    | `number`  | `300`         | Debounce delay in ms.                               |

### Opt-in Search Bar

These props apply only with `searchBar`.

| Prop               | Type                                     | Default    | Description                                                                         |
| ------------------ | ---------------------------------------- | ---------- | ----------------------------------------------------------------------------------- |
| `searchBar`        | `boolean`                                | `false`    | Show `VcSearchBar` instead of the classic search header.                            |
| `searchBarVariant` | `"inline" \| "summary"`                  | `"inline"` | Wide bar: chips in the row, or the applied field names on the Filters button.       |
| `searchViews`      | `SearchBarView[]`                        | --         | Views from code; one may be the `default`.                                          |
| `searchName`       | `string`                                 | --         | Bar name for external filters. Defaults to the blade's name.                        |
| `filterCounts`     | `Record<string, Record<string, number>>` | --         | Result count per option value, per filter id.                                       |
| `unfilteredCount`  | `number`                                 | --         | Rows without the bar's filters and search; the footer status reads "filtered from". |

### Filters

| Prop            | Type                                       | Default | Description                                                                                                                                                     |
| --------------- | ------------------------------------------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `globalFilters` | `(GlobalFilterConfig \| SearchBarField)[]` | --      | Global filter panel configuration (bar fields with `searchBar`). Search-bar shapes (`{ toggle: true }`, `{ number: true }`, custom) work with `searchBar` only. |

### State Persistence

| Prop           | Type                   | Default   | Description                                                                                                          |
| -------------- | ---------------------- | --------- | -------------------------------------------------------------------------------------------------------------------- |
| `stateKey`     | `string`               | --        | Key for persisting state; with `searchBar` also the key of saved views and URL filters. Omit to disable persistence. |
| `stateStorage` | `"local" \| "session"` | `"local"` | Storage backend.                                                                                                     |

### Empty States

| Prop            | Type               | Default | Description                                                     |
| --------------- | ------------------ | ------- | --------------------------------------------------------------- |
| `emptyState`    | `TableStateConfig` | --      | `{ icon?, title?, description?, actionLabel?, actionHandler? }` |
| `notFoundState` | `TableStateConfig` | --      | Same shape, shown when search/filters are active.               |

### Mobile

| Prop                | Type                      | Default | Description                                     |
| ------------------- | ------------------------- | ------- | ----------------------------------------------- |
| `pullToRefresh`     | `boolean`                 | `false` | Enable pull-to-refresh on mobile.               |
| `pullToRefreshText` | `PullToRefreshTextConfig` | --      | Custom text for pull/release/refreshing states. |
| `reorderableRows`   | `boolean`                 | `false` | Enable row drag-and-drop.                       |

---

## VcDataTable Events Reference

### Selection Events

| Event                    | Payload                               | Description                                        |
| ------------------------ | ------------------------------------- | -------------------------------------------------- |
| `update:selection`       | `T \| T[]`                            | v-model update for selection.                      |
| `update:selectAll`       | `boolean`                             | v-model update for select-all checkbox.            |
| `update:selectAllActive` | `boolean`                             | v-model update for "select all" active state.      |
| `row-select`             | `{ data: T, originalEvent: Event }`   | Row selected.                                      |
| `row-unselect`           | `{ data: T, originalEvent: Event }`   | Row deselected.                                    |
| `row-select-all`         | `{ data: T[], originalEvent: Event }` | All visible rows selected.                         |
| `row-unselect-all`       | `{ data: T[], originalEvent: Event }` | All visible rows deselected.                       |
| `select-all`             | `{ selected: boolean }`               | "Select all" banner toggle (includes non-visible). |

### Editing Events

| Event                | Payload                                                        | Description                                |
| -------------------- | -------------------------------------------------------------- | ------------------------------------------ |
| `update:editingRows` | `T[]`                                                          | v-model update for currently editing rows. |
| `cell-edit-init`     | `{ data: T, field: string, index: number }`                    | Cell entered edit mode.                    |
| `cell-edit-complete` | `{ data: T, field: string, newValue: unknown, index: number }` | Cell edit committed.                       |
| `cell-edit-cancel`   | `{ data: T, field: string, index: number }`                    | Cell edit cancelled.                       |
| `row-edit-init`      | `{ data: T, index: number }`                                   | Row entered edit mode.                     |
| `row-edit-save`      | `{ data: T, newData: T, index: number }`                       | Row edits saved.                           |
| `row-edit-cancel`    | `{ data: T, index: number }`                                   | Row edits cancelled.                       |
| `edit-save`          | `{ changes: EditChange<T>[] }`                                 | Bulk inline edits saved.                   |
| `edit-cancel`        | --                                                             | Bulk inline editing cancelled.             |
| `row-add`            | `{ defaults: Record<string, unknown>, cancel: () => void }`    | New row being added.                       |
| `row-remove`         | `{ data: T, index: number, cancel: () => void }`               | Row being removed.                         |

### Sorting Events

| Event                  | Payload                                      | Description                                  |
| ---------------------- | -------------------------------------------- | -------------------------------------------- |
| `update:sortField`     | `string`                                     | v-model update for sorted field.             |
| `update:sortOrder`     | `number`                                     | v-model update for sort direction.           |
| `update:multiSortMeta` | `SortMeta[]`                                 | v-model update for multi-sort.               |
| `sort`                 | `{ sortField?, sortOrder?, multiSortMeta? }` | Sort changed -- use for server-side sorting. |

### Filtering Events

| Event    | Payload                                                    | Description               |
| -------- | ---------------------------------------------------------- | ------------------------- |
| `filter` | `{ filters: Record<string, unknown>, filteredValue: T[] }` | Any filter value changed. |

### Row Interaction Events

| Event        | Payload                                            | Description                                                                                                                                     |
| ------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `row-click`  | `{ data: T, index: number, originalEvent: Event }` | Row clicked. Not emitted for a click into an editable cell (`edit-mode="cell"`) or on a control inside a cell: a button, link, field or switch. |
| `row-action` | `{ action: TableAction, item: T, index: number }`  | Row action triggered.                                                                                                                           |

### Reorder Events

| Event               | Payload                                | Description                  |
| ------------------- | -------------------------------------- | ---------------------------- |
| `row-reorder`       | `{ dragIndex, dropIndex, value: T[] }` | Row drag-and-drop completed. |
| `column-resize-end` | `{ columns: { id, width }[] }`         | Column resize completed.     |
| `column-reorder`    | `{ columns: { id, ... }[] }`           | Column reorder completed.    |

### Expansion Events

| Event                      | Payload                                  | Description                         |
| -------------------------- | ---------------------------------------- | ----------------------------------- |
| `update:expandedRows`      | `T[]`                                    | v-model update for expanded rows.   |
| `row-expand`               | `{ data: T, originalEvent: Event }`      | Row expanded.                       |
| `row-collapse`             | `{ data: T, originalEvent: Event }`      | Row collapsed.                      |
| `update:expandedRowGroups` | `string[]`                               | v-model update for expanded groups. |
| `rowgroup-expand`          | `{ data: string, originalEvent: Event }` | Row group expanded.                 |
| `rowgroup-collapse`        | `{ data: string, originalEvent: Event }` | Row group collapsed.                |

### Other Events

| Event                 | Payload                   | Description                        |
| --------------------- | ------------------------- | ---------------------------------- |
| `pagination-click`    | `number`                  | Page button clicked.               |
| `update:searchValue`  | `string`                  | v-model update for search input.   |
| `search`              | `string`                  | Debounced search value.            |
| `load-more`           | --                        | Infinite scroll threshold reached. |
| `pull-refresh`        | --                        | Mobile pull-to-refresh triggered.  |
| `state-save`          | `DataTablePersistedState` | State saved to storage.            |
| `state-restore`       | `DataTablePersistedState` | State restored from storage.       |
| `update:activeItemId` | `string \| undefined`     | v-model update for active row.     |

---

## VcDataTable Slots Reference

| Slot                    | Props                                                           | Description                                                                                             |
| ----------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `default`               | --                                                              | VcColumn declarations (required).                                                                       |
| `header`                | --                                                              | Custom header content above the table.                                                                  |
| `footer`                | --                                                              | Custom footer content below the table body.                                                             |
| `search-header-actions` | `SearchBarSlotProps` with `searchBar`, else --                  | Extra buttons in the search toolbar (beside filter icon); at the end of the bar's row with `searchBar`. |
| `selection-banner`      | `{ count, totalCount, isSelectAll, selectAll, clearSelection }` | Custom selection banner.                                                                                |
| `expansion`             | `{ data: T, index: number }`                                    | Content rendered below an expanded row (desktop and mobile).                                            |
| `empty`                 | --                                                              | Custom empty state (no items, no search).                                                               |
| `not-found`             | `SearchBarNotFoundSlotProps` with `searchBar`, else --          | Custom not-found state (no items + active search/filters).                                              |
| `loading`               | --                                                              | Custom loading state.                                                                                   |
| `groupheader`           | `{ data: T, index: number }`                                    | Custom row group header.                                                                                |
| `groupfooter`           | `{ data: T, index: number }`                                    | Custom row group footer.                                                                                |
| `pagination`            | `{ pages, currentPage, onPageClick }`                           | Custom pagination replacing built-in VcPagination.                                                      |

---

## Recipes

### Recipe 1: Products List Blade

A typical list blade with search, pagination, row actions, and empty states.

```vue
<template>
  <VcBlade
    :title="$t('PRODUCTS.LIST.TITLE')"
    width="50%"
    :expanded="expanded"
    :toolbar-items="toolbar"
    @close="$emit('close:blade')"
  >
    <VcDataTable
      v-model:sort-field="sortField"
      v-model:sort-order="sortOrder"
      v-model:search-value="searchValue"
      v-model:active-item-id="selectedItemId"
      v-model:selection="selectedProducts"
      :loading="loading"
      class="tw-grow tw-basis-0"
      selection-mode="multiple"
      :items="products"
      :row-actions="getActions"
      :pagination="{ currentPage: page, pages: totalPages }"
      :searchable="true"
      :search-placeholder="$t('PRODUCTS.LIST.SEARCH_PLACEHOLDER')"
      :total-count="totalCount"
      state-key="products_list"
      :pull-to-refresh="true"
      :empty-state="{
        icon: 'lucide-package-open',
        title: $t('PRODUCTS.LIST.EMPTY'),
        actionLabel: $t('PRODUCTS.LIST.ADD'),
        actionHandler: addProduct,
      }"
      :not-found-state="{
        icon: 'lucide-search-x',
        title: $t('PRODUCTS.LIST.NOT_FOUND'),
        actionLabel: $t('PRODUCTS.LIST.CLEAR_SEARCH'),
        actionHandler: () => {
          searchValue = '';
        },
      }"
      @search="onSearch"
      @row-click="onRowClick"
      @pagination-click="onPageChange"
      @pull-refresh="reload"
    >
      <VcColumn
        id="imgSrc"
        :title="$t('PRODUCTS.LIST.IMAGE')"
        width="60px"
        :always-visible="true"
        type="image"
        mobile-role="image"
      />
      <VcColumn
        id="name"
        field="name"
        :title="$t('PRODUCTS.LIST.NAME')"
        :sortable="true"
        :always-visible="true"
        mobile-role="title"
      />
      <VcColumn
        id="createdDate"
        field="createdDate"
        :title="$t('PRODUCTS.LIST.CREATED')"
        type="date-ago"
        :sortable="true"
        mobile-role="field"
      />
      <VcColumn
        id="price"
        field="price"
        :title="$t('PRODUCTS.LIST.PRICE')"
        type="money"
        align="end"
        :sortable="true"
        mobile-role="field"
      />
      <VcColumn
        id="stock"
        field="stock"
        :title="$t('PRODUCTS.LIST.STOCK')"
        type="number"
        mobile-role="field"
      />
      <VcColumn
        id="status"
        field="status"
        :title="$t('PRODUCTS.LIST.STATUS')"
        mobile-role="status"
      />
    </VcDataTable>
  </VcBlade>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { VcBlade, VcDataTable, VcColumn } from "@vc-shell/framework";

const sortField = ref("name");
const sortOrder = ref<1 | -1 | 0>(1);
const searchValue = ref("");
const selectedItemId = ref<string>();
const selectedProducts = ref<Product[]>([]);
const page = ref(1);

function onSearch(keyword: string) {
  page.value = 1;
  fetchProducts({ keyword, sort: `${sortField.value}:${sortOrder.value === 1 ? "ASC" : "DESC"}` });
}

function onPageChange(newPage: number) {
  page.value = newPage;
  fetchProducts({ page: newPage });
}

function onRowClick(event: { data: Product }) {
  openProductBlade(event.data.id);
}
</script>
```

### Recipe 2: Server-Side Sorting and Pagination

Handle sorting and paging entirely on the backend:

```vue
<template>
  <VcDataTable
    :items="orders"
    :loading="loading"
    v-model:sort-field="sortField"
    v-model:sort-order="sortOrder"
    :pagination="{ currentPage: page, pages: totalPages }"
    :total-count="totalCount"
    @sort="onSort"
    @pagination-click="onPage"
  >
    <VcColumn
      id="number"
      field="number"
      title="Order #"
      sortable
    />
    <VcColumn
      id="customer"
      field="customerName"
      title="Customer"
      sortable
      sort-field="customer.name"
    />
    <VcColumn
      id="total"
      field="total"
      title="Total"
      type="money"
      sortable
      align="end"
    />
    <VcColumn
      id="date"
      field="createdDate"
      title="Date"
      type="datetime"
      sortable
    />
  </VcDataTable>
</template>

<script setup lang="ts">
const sortField = ref("createdDate");
const sortOrder = ref<1 | -1 | 0>(-1);
const page = ref(1);

async function fetchOrders() {
  loading.value = true;
  const {
    items,
    totalCount: total,
    pages,
  } = await api.searchOrders({
    sort: sortOrder.value !== 0 ? `${sortField.value}:${sortOrder.value === 1 ? "ASC" : "DESC"}` : undefined,
    skip: (page.value - 1) * 20,
    take: 20,
  });
  orders.value = items;
  totalCount.value = total;
  totalPages.value = pages;
  loading.value = false;
}

function onSort() {
  page.value = 1;
  fetchOrders();
}
function onPage(p: number) {
  page.value = p;
  fetchOrders();
}
</script>
```

### Recipe 3: Editable Price List with Validation

```vue
<template>
  <VcDataTable
    :items="priceList"
    edit-mode="inline"
    :add-row="{ enabled: true, position: 'header', label: 'Add Price' }"
    :validation-rules="rules"
    @edit-save="onSave"
    @row-add="onRowAdd"
    @row-remove="onRowRemove"
  >
    <VcColumn
      id="sku"
      field="sku"
      title="SKU"
      editable
    />
    <VcColumn
      id="name"
      field="name"
      title="Product Name"
      editable
    />
    <VcColumn
      id="listPrice"
      field="listPrice"
      title="List Price"
      type="money"
      editable
      align="end"
    />
    <VcColumn
      id="salePrice"
      field="salePrice"
      title="Sale Price"
      type="money"
      editable
      align="end"
    />
    <VcColumn
      id="minQuantity"
      field="minQuantity"
      title="Min Qty"
      type="number"
      editable
      align="end"
    />
  </VcDataTable>
</template>

<script setup lang="ts">
const rules = {
  sku: (v: unknown) => (v ? true : "SKU is required"),
  name: (v: unknown) => (v ? true : "Name is required"),
  listPrice: (v: unknown) => (Number(v) > 0 ? true : "Must be greater than 0"),
  salePrice: (v: unknown, row: any) => (Number(v) <= Number(row.listPrice) ? true : "Sale price cannot exceed list price"),
};

function onSave(event: { changes: EditChange[] }) {
  event.changes.forEach(({ newData }) => {
    api.updatePrice(newData);
  });
}

function onRowAdd(event: { defaults: Record<string, unknown> }) {
  event.defaults.listPrice = 0;
  event.defaults.salePrice = 0;
  event.defaults.minQuantity = 1;
}

function onRowRemove(event: { data: PriceEntry; cancel: () => void }) {
  if (!confirm(`Delete ${event.data.sku}?`)) {
    event.cancel();
  }
}
</script>
```

---

## Common Mistakes

!!! warning "Performance: avoid mutating the items array in-place"
Always replace `items` with a new array reference instead of using `splice` or `push` directly on the reactive array. Vue cannot track in-place mutations reliably in all scenarios, and VcDataTable's row reorder logic depends on receiving a fresh array to reset the pending-reorder state.

### 1. Missing `dataKey` with non-`id` identifiers

```vue
<!-- WRONG: items have `sku` as primary key, but dataKey defaults to "id" -->
<VcDataTable :items="products">
  <VcColumn id="sku" field="sku" title="SKU" />
</VcDataTable>

<!-- CORRECT: tell the table which field is the unique key -->
<VcDataTable :items="products" data-key="sku">
  <VcColumn id="sku" field="sku" title="SKU" />
</VcDataTable>
```

### 2. Forgetting `editable` on VcColumn

```vue
<!-- WRONG: edit-mode is set, but no columns are marked editable -->
<VcDataTable :items="products" edit-mode="cell">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>

<!-- CORRECT: add `editable` to columns that should be editable -->
<VcDataTable :items="products" edit-mode="cell">
  <VcColumn id="name" field="name" title="Name" editable />
</VcDataTable>
```

### 3. Infinite scroll without `scroll-height`

```vue
<!-- WRONG: table grows to fit all items, scroll event never fires -->
<VcDataTable :items="products" :infinite-scroll="true" @load-more="load">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>

<!-- CORRECT: constrain the height so internal scrolling activates -->
<VcDataTable :items="products" :infinite-scroll="true" scroll-height="500px" @load-more="load">
  <VcColumn id="name" field="name" title="Name" />
</VcDataTable>
```

### 4. Mutating items array instead of replacing it

```vue
<!-- WRONG: Vue cannot detect in-place splice for reactivity -->
<script setup>
function onReorder(event) {
  products.value.splice(event.dragIndex, 1);
  // ...
}
</script>

<!-- CORRECT: replace the whole array -->
<script setup>
function onReorder(event) {
  products.value = event.value; // event.value is the new array
}
</script>
```

### 5. Using `type="date-time"` instead of `type="datetime"`

```vue
<!-- WRONG: VcColumn uses "datetime" (no hyphen) -->
<VcColumn id="date" field="createdDate" type="date-time" />

<!-- CORRECT -->
<VcColumn id="date" field="createdDate" type="datetime" />
```

> **Note:** The legacy `ITableColumns` interface uses `"date-time"` with a hyphen. VcColumn and VcDataTable use `"datetime"` without one. VcTableAdapter handles the mapping automatically.

### 6. Duplicate column IDs

```vue
<!-- WRONG: two columns with the same id causes unpredictable behavior -->
<VcColumn id="name" field="firstName" title="First Name" />
<VcColumn id="name" field="lastName" title="Last Name" />

<!-- CORRECT: each id must be unique -->
<VcColumn id="firstName" field="firstName" title="First Name" />
<VcColumn id="lastName" field="lastName" title="Last Name" />
```

### 7. Passing `isRowSelectable` as a static value

```vue
<!-- WRONG: captured once at setup, never updates -->
<script setup>
const isSelectable = (item) => item.stock > 0;
</script>

<!-- CORRECT: this works fine because the function reference is stable.
     The mistake is passing it to a composable that captures it statically.
     If you use VcDataTable's prop directly, it always re-evaluates. -->
<VcDataTable :is-row-selectable="(item) => item.stock > 0">
  ...
</VcDataTable>
```

### 8. Shared `stateKey` between tables

```vue
<!-- WRONG: both tables write to the same storage key -->
<VcDataTable :items="products" state-key="list">...</VcDataTable>
<VcDataTable :items="orders" state-key="list">...</VcDataTable>

<!-- CORRECT: unique keys -->
<VcDataTable :items="products" state-key="products-list">...</VcDataTable>
<VcDataTable :items="orders" state-key="orders-list">...</VcDataTable>
```

### 9. Not resetting the page when the search changes

```ts
// WRONG: search persists, but the page is not reset.
// On a later page, the URL keeps `_page=3`; reloading a narrow search
// requests page 3 of the filtered set → empty "nothing found" on reload.
const { searchValue } = useTableSearch({ stateKey: "products_list" });
watch([sortExpression, searchValue, () => pagination.skip], load);

// CORRECT: reset to page 1 before reloading on a new keyword.
const { searchValue } = useTableSearch({ stateKey: "products_list" });
watch(searchValue, () => pagination.setPage(1));
watch([sortExpression, searchValue, () => pagination.skip], load);
```

---

## Related Components

| Component                      | Description                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| **VcTableAdapter** (`VcTable`) | Legacy API wrapper around VcDataTable. Exported as `VcTable` for backward compatibility. Use VcDataTable directly for new code. |
| **VcColumn**                   | Renderless column definition component. Must be a direct child of VcDataTable.                                                  |
| **TableColumnSwitcher**        | Column visibility panel -- built into VcDataTable, no separate usage needed.                                                    |
| **VcPagination**               | Pagination molecule -- used internally when the `pagination` prop is set. Can be used standalone.                               |
| **TableSearchHeader**          | Search bar + toolbar -- built into VcDataTable when `searchable` is `true`.                                                     |

---

## Accessibility

- Table root has `aria-busy` when loading.
- Selection checkboxes use native `<input type="checkbox">` with labels.
- Sort indicators are announced via `aria-sort` on column headers.
- Keyboard: Tab through interactive cells; Enter/Escape to commit/cancel edits.
- Empty state provides a descriptive message for screen readers.
