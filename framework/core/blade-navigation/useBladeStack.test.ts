import { describe, it, expect, vi, beforeEach } from "vitest";
import { computed } from "vue";
import { createBladeStack } from "@core/blade-navigation/useBladeStack";
import type { IBladeRegistry } from "@core/composables/useBladeRegistry";
import type { IBladeStack } from "@core/blade-navigation/types";

// ── Mock registry ──────────────────────────────────────────────────────────────

function createMockRegistry(
  blades: Record<string, { route?: string; isWorkspace?: boolean; permissions?: string | string[] }> = {},
): IBladeRegistry {
  const map = new Map(
    Object.entries(blades).map(([name, data]) => [
      name,
      {
        component: {} as any,
        route: data.route,
        isWorkspace: data.isWorkspace ?? false,
        permissions: data.permissions,
      },
    ]),
  );

  return {
    registeredBladesMap: computed(() => map),
    getBlade: (name: string) => map.get(name),
    getBladeComponent: (name: string) => map.get(name)?.component,
    getBladeByRoute: (route: string) => {
      const normalized = route.replace(/^\/+/, "");
      for (const [name, data] of map.entries()) {
        if (data.route?.replace(/^\/+/, "") === normalized) return { name, data };
      }
      return undefined;
    },
  };
}

// Default registry with test blades
function defaultRegistry() {
  return createMockRegistry({
    Orders: { route: "/orders" },
    OrderDetails: { route: "/order" },
    Products: { route: "/products" },
    ProductDetails: { route: "/product" },
    Settings: { route: "/settings" },
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────────

describe("createBladeStack", () => {
  let stack: IBladeStack;

  beforeEach(() => {
    stack = createBladeStack(defaultRegistry());
  });

  // ── Initial state ──────────────────────────────────────────────────────────

  describe("initial state", () => {
    it("starts with empty blade stack", () => {
      expect(stack.blades.value).toEqual([]);
    });

    it("has no workspace", () => {
      expect(stack.workspace.value).toBeUndefined();
    });

    it("has no active blade", () => {
      expect(stack.activeBlade.value).toBeUndefined();
    });
  });

  // ── openWorkspace ──────────────────────────────────────────────────────────

  describe("openWorkspace", () => {
    it("opens a workspace blade", async () => {
      await stack.openWorkspace({ name: "Orders" });

      expect(stack.blades.value).toHaveLength(1);
      expect(stack.workspace.value?.name).toBe("Orders");
      expect(stack.workspace.value?.url).toBe("/orders");
      expect(stack.workspace.value?.visible).toBe(true);
    });

    it("does not set param on workspace", async () => {
      await stack.openWorkspace({ name: "Orders" });
      expect(stack.workspace.value?.param).toBeUndefined();
    });

    it("replaces existing workspace", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openWorkspace({ name: "Products" });

      expect(stack.blades.value).toHaveLength(1);
      expect(stack.workspace.value?.name).toBe("Products");
    });

    it("clears child blades when switching workspace", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "123" });

      expect(stack.blades.value).toHaveLength(2);

      await stack.openWorkspace({ name: "Products" });

      expect(stack.blades.value).toHaveLength(1);
      expect(stack.workspace.value?.name).toBe("Products");
    });

    it("keeps the stack when an open blade refuses to close", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "123" });
      const childId = stack.activeBlade.value!.id;
      stack.registerBeforeClose(childId, async () => true);

      await stack.openWorkspace({ name: "Products" });

      expect(stack.workspace.value?.name).toBe("Orders");
      expect(stack.activeBlade.value?.id).toBe(childId);
    });

    it("asks the workspace blade too before switching", async () => {
      await stack.openWorkspace({ name: "Orders" });
      const guard = vi.fn(async () => false);
      stack.registerBeforeClose(stack.workspace.value!.id, guard);

      await stack.openWorkspace({ name: "Products" });

      expect(guard).toHaveBeenCalledOnce();
      expect(stack.workspace.value?.name).toBe("Products");
    });

    it("is a no-op when opening the same workspace", async () => {
      await stack.openWorkspace({ name: "Orders" });
      const firstId = stack.workspace.value!.id;

      await stack.openWorkspace({ name: "Orders" });
      expect(stack.workspace.value!.id).toBe(firstId);
    });

    it("throws for unregistered blade", async () => {
      await expect(stack.openWorkspace({ name: "NonExistent" })).rejects.toThrow("not found in registry");
    });

    it("calls onOpen callback", async () => {
      const onOpen = vi.fn();
      await stack.openWorkspace({ name: "Orders", onOpen });
      expect(onOpen).toHaveBeenCalledOnce();
    });

    it("passes options to descriptor", async () => {
      await stack.openWorkspace({
        name: "Orders",
        options: { filter: "pending" },
      });
      expect(stack.workspace.value?.options).toEqual({ filter: "pending" });
    });
  });

  // ── openBlade ──────────────────────────────────────────────────────────────

  describe("openBlade", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
    });

    it("opens a child blade", async () => {
      await stack.openBlade({ name: "OrderDetails", param: "uuid-1" });

      expect(stack.blades.value).toHaveLength(2);
      expect(stack.blades.value[1].name).toBe("OrderDetails");
      expect(stack.blades.value[1].param).toBe("uuid-1");
      expect(stack.blades.value[1].parentId).toBe(stack.workspace.value?.id);
    });

    it("replaces existing child when opening new child", async () => {
      await stack.openBlade({ name: "OrderDetails", param: "id-1" });
      const firstChildId = stack.blades.value[1].id;

      await stack.openBlade({
        name: "OrderDetails",
        param: "id-2",
        parentId: stack.workspace.value?.id,
      });

      expect(stack.blades.value).toHaveLength(2);
      expect(stack.blades.value[1].param).toBe("id-2");
      expect(stack.blades.value[1].id).not.toBe(firstChildId);
    });

    it("throws when no parent exists", async () => {
      stack._restoreStack([]); // Clear stack

      await expect(stack.openBlade({ name: "OrderDetails", param: "1" })).rejects.toThrow("no parent blade found");
    });

    it("throws for unregistered blade", async () => {
      await expect(stack.openBlade({ name: "Unknown" })).rejects.toThrow("not found in registry");
    });

    it("calls onOpen callback", async () => {
      const onOpen = vi.fn();
      await stack.openBlade({ name: "OrderDetails", onOpen });
      expect(onOpen).toHaveBeenCalledOnce();
    });

    it("passes options to child descriptor", async () => {
      await stack.openBlade({
        name: "OrderDetails",
        options: { orderId: "abc" },
      });
      expect(stack.blades.value[1].options).toEqual({ orderId: "abc" });
    });

    it("checks guards before closing existing children", async () => {
      await stack.openBlade({ name: "OrderDetails", param: "1" });

      // Register a guard that prevents close
      stack.registerBeforeClose(
        stack.blades.value[1].id,
        async () => true, // true = prevent
      );

      // Try opening a new child — should be prevented
      await stack.openBlade({
        name: "OrderDetails",
        param: "2",
        parentId: stack.workspace.value?.id,
      });

      // Old child should still be there
      expect(stack.blades.value[1].param).toBe("1");
    });
  });

  // ── closeBlade ─────────────────────────────────────────────────────────────

  describe("closeChildren", () => {
    it("closes the children and reports nothing prevented it", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "123" });

      const prevented = await stack.closeChildren(stack.workspace.value!.id);

      expect(prevented).toBe(false);
      expect(stack.blades.value).toHaveLength(1);
    });

    it("reports that a child refused to close, so the parent can stop", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "123" });
      stack.registerBeforeClose(stack.activeBlade.value!.id, async () => true);

      const prevented = await stack.closeChildren(stack.workspace.value!.id);

      expect(prevented).toBe(true);
      expect(stack.blades.value).toHaveLength(2);
    });

    it("reports nothing prevented when there are no children", async () => {
      await stack.openWorkspace({ name: "Orders" });
      expect(await stack.closeChildren(stack.workspace.value!.id)).toBe(false);
    });
  });

  describe("closeBlade", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "uuid-1" });
    });

    it("closes a child blade", async () => {
      const childId = stack.blades.value[1].id;
      const prevented = await stack.closeBlade(childId);

      expect(prevented).toBe(false);
      expect(stack.blades.value).toHaveLength(1);
    });

    it("cannot close the workspace blade", async () => {
      const wsId = stack.workspace.value!.id;
      const prevented = await stack.closeBlade(wsId);

      expect(prevented).toBe(false);
      expect(stack.blades.value).toHaveLength(2);
    });

    it("returns false for non-existent blade", async () => {
      const prevented = await stack.closeBlade("non-existent-id");
      expect(prevented).toBe(false);
    });

    it("respects beforeClose guard", async () => {
      const childId = stack.blades.value[1].id;

      stack.registerBeforeClose(childId, async () => true); // prevent close

      const prevented = await stack.closeBlade(childId);
      expect(prevented).toBe(true);
      expect(stack.blades.value).toHaveLength(2);
    });

    it("allows close when guard returns false", async () => {
      const childId = stack.blades.value[1].id;

      stack.registerBeforeClose(childId, async () => false); // allow close

      const prevented = await stack.closeBlade(childId);
      expect(prevented).toBe(false);
      expect(stack.blades.value).toHaveLength(1);
    });

    it("force closes without asking the blade's own guard", async () => {
      const childId = stack.blades.value[1].id;
      const guard = vi.fn(async () => true); // dirty: would prevent close

      stack.registerBeforeClose(childId, guard);

      const prevented = await stack.closeBlade(childId, { force: true });
      expect(prevented).toBe(false);
      expect(guard).not.toHaveBeenCalled();
      expect(stack.blades.value).toHaveLength(1);
    });

    it("asks the guard when force is not set", async () => {
      const childId = stack.blades.value[1].id;
      const guard = vi.fn(async () => true);

      stack.registerBeforeClose(childId, guard);

      const prevented = await stack.closeBlade(childId, {});
      expect(prevented).toBe(true);
      expect(guard).toHaveBeenCalledOnce();
      expect(stack.blades.value).toHaveLength(2);
    });

    it("force still asks the guards of child blades", async () => {
      const parentId = stack.blades.value[1].id;
      await stack.openBlade({ name: "ProductDetails", param: "p1", parentId });
      const childGuard = vi.fn(async () => true);
      stack.registerBeforeClose(stack.blades.value[2].id, childGuard);

      const prevented = await stack.closeBlade(parentId, { force: true });
      expect(prevented).toBe(true);
      expect(childGuard).toHaveBeenCalledOnce();
      expect(stack.blades.value).toHaveLength(3);
    });

    it("calls onClose callback", async () => {
      const onClose = vi.fn();

      // Open blade with onClose
      await stack.openBlade({
        name: "ProductDetails",
        param: "p1",
        onClose,
        parentId: stack.blades.value[1].id,
      });

      const childId = stack.blades.value[2].id;
      await stack.closeBlade(childId);

      expect(onClose).toHaveBeenCalledOnce();
    });

    it("closes all descendants when closing a middle blade", async () => {
      // Open: Orders → OrderDetails → ProductDetails
      await stack.openBlade({
        name: "ProductDetails",
        param: "p1",
        parentId: stack.blades.value[1].id,
      });

      expect(stack.blades.value).toHaveLength(3);

      // Close OrderDetails → should also close ProductDetails
      const orderDetailsId = stack.blades.value[1].id;
      await stack.closeBlade(orderDetailsId);

      expect(stack.blades.value).toHaveLength(1);
    });
  });

  // ── replaceCurrentBlade (true replacement) ─────────────────────────────────

  describe("replaceCurrentBlade", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "old-id" });
    });

    it("truly replaces the active blade at same index", async () => {
      await stack.replaceCurrentBlade({
        name: "ProductDetails",
        param: "new-id",
      });

      // Stack: workspace + replacement (old blade destroyed)
      expect(stack.blades.value).toHaveLength(2);
      expect(stack.blades.value[1].name).toBe("ProductDetails");
      expect(stack.blades.value[1].param).toBe("new-id");
      expect(stack.blades.value[1].visible).toBe(true);
    });

    it("keeps the same parentId as the replaced blade", async () => {
      const originalParentId = stack.blades.value[1].parentId;

      await stack.replaceCurrentBlade({
        name: "ProductDetails",
        param: "new-id",
      });

      expect(stack.blades.value[1].parentId).toBe(originalParentId);
    });

    it("throws with no active blade", async () => {
      stack._restoreStack([]);

      await expect(stack.replaceCurrentBlade({ name: "OrderDetails" })).rejects.toThrow("No active blade to replace");
    });
  });

  // ── coverCurrentBlade (hide + stack) ──────────────────────────────────────

  describe("coverCurrentBlade", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "old-id" });
    });

    it("hides the active blade and appends new one", async () => {
      await stack.coverCurrentBlade({
        name: "ProductDetails",
        param: "new-id",
      });

      // Stack: workspace + hidden original + covering blade
      expect(stack.blades.value).toHaveLength(3);
      expect(stack.blades.value[1].name).toBe("OrderDetails");
      expect(stack.blades.value[1].visible).toBe(false);
      expect(stack.blades.value[2].name).toBe("ProductDetails");
      expect(stack.blades.value[2].param).toBe("new-id");
      expect(stack.blades.value[2].visible).toBe(true);
    });

    it("sets parentId to hidden blade (for callParent routing)", async () => {
      const hiddenBladeId = stack.blades.value[1].id;

      await stack.coverCurrentBlade({
        name: "ProductDetails",
        param: "new-id",
      });

      // parentId is the hidden blade, not the workspace —
      // this ensures callParent reaches the hidden blade's exposed methods.
      expect(stack.blades.value[2].parentId).toBe(hiddenBladeId);
    });

    it("throws with no active blade", async () => {
      stack._restoreStack([]);

      await expect(stack.coverCurrentBlade({ name: "OrderDetails" })).rejects.toThrow("No active blade to cover");
    });
  });

  // ── activeBlade ────────────────────────────────────────────────────────────

  describe("activeBlade", () => {
    it("returns last visible blade", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "1" });

      expect(stack.activeBlade.value?.name).toBe("OrderDetails");
    });

    it("returns workspace when no children", async () => {
      await stack.openWorkspace({ name: "Orders" });
      expect(stack.activeBlade.value?.name).toBe("Orders");
    });
  });

  // ── Error management ───────────────────────────────────────────────────────

  describe("error management", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
    });

    it("sets error on blade", () => {
      const wsId = stack.workspace.value!.id;
      stack.setBladeError(wsId, new Error("test error"));

      expect(stack.blades.value[0].error).toBeInstanceOf(Error);
    });

    it("clears error on blade", () => {
      const wsId = stack.workspace.value!.id;
      stack.setBladeError(wsId, new Error("test error"));
      stack.clearBladeError(wsId);

      expect(stack.blades.value[0].error).toBeUndefined();
    });

    it("ignores non-existent blade", () => {
      stack.setBladeError("fake-id", new Error("nope"));
      // No error thrown, just no-op
      expect(stack.blades.value[0].error).toBeUndefined();
    });
  });

  // ── _restoreStack ──────────────────────────────────────────────────────────

  describe("_restoreStack", () => {
    it("replaces entire stack", async () => {
      await stack.openWorkspace({ name: "Orders" });

      stack._restoreStack([
        { id: "r1", name: "Products", url: "/products", visible: true },
        { id: "r2", name: "ProductDetails", url: "/product", param: "p1", parentId: "r1", visible: true },
      ]);

      expect(stack.blades.value).toHaveLength(2);
      expect(stack.workspace.value?.name).toBe("Products");
      expect(stack.blades.value[1].param).toBe("p1");
    });
  });

  // ── workspace permissions ─────────────────────────────────────────────────

  describe("workspace permissions", () => {
    it("blocks openWorkspace when hasAccess returns false", async () => {
      const registry = createMockRegistry({
        Orders: { route: "/orders", isWorkspace: true, permissions: "order:read" },
      });
      const hasAccess = vi.fn().mockReturnValue(false);
      const permStack = createBladeStack(registry, hasAccess);

      await permStack.openWorkspace({ name: "Orders" });

      expect(permStack.blades.value).toEqual([]);
      expect(hasAccess).toHaveBeenCalledWith("order:read");
    });

    it("allows openWorkspace when hasAccess returns true", async () => {
      const registry = createMockRegistry({
        Orders: { route: "/orders", isWorkspace: true, permissions: "order:read" },
      });
      const hasAccess = vi.fn().mockReturnValue(true);
      const permStack = createBladeStack(registry, hasAccess);

      await permStack.openWorkspace({ name: "Orders" });

      expect(permStack.blades.value).toHaveLength(1);
      expect(permStack.blades.value[0].name).toBe("Orders");
      expect(hasAccess).toHaveBeenCalledWith("order:read");
    });

    it("allows openWorkspace when blade has no permissions defined", async () => {
      const registry = createMockRegistry({
        Orders: { route: "/orders", isWorkspace: true },
      });
      const hasAccess = vi.fn().mockReturnValue(true);
      const permStack = createBladeStack(registry, hasAccess);

      await permStack.openWorkspace({ name: "Orders" });

      expect(permStack.blades.value).toHaveLength(1);
      expect(hasAccess).not.toHaveBeenCalled();
    });

    it("allows openWorkspace when hasAccess is not provided", async () => {
      const registry = createMockRegistry({
        Orders: { route: "/orders", isWorkspace: true, permissions: "order:read" },
      });
      const permStack = createBladeStack(registry);

      await permStack.openWorkspace({ name: "Orders" });

      expect(permStack.blades.value).toHaveLength(1);
    });
  });

  // ── maximized store ────────────────────────────────────────────────────────

  describe("maximized store", () => {
    it("defaults to false and toggles", () => {
      const stack = createBladeStack(createMockRegistry());
      const ref = stack.getMaximizedRef("blade-1");
      expect(ref.value).toBe(false);
      stack.toggleMaximized("blade-1");
      expect(ref.value).toBe(true);
      expect(stack.isMaximized("blade-1")).toBe(true);
      stack.setMaximized("blade-1", false);
      expect(ref.value).toBe(false);
    });

    it("returns the same ref instance for the same id", () => {
      const stack = createBladeStack(createMockRegistry());
      expect(stack.getMaximizedRef("blade-1")).toBe(stack.getMaximizedRef("blade-1"));
    });

    it.each([
      ["openBlade", (s: IBladeStack) => s.openBlade({ name: "ProductDetails" })],
      ["replaceCurrentBlade", (s: IBladeStack) => s.replaceCurrentBlade({ name: "ProductDetails" })],
    ])("un-maximizes the stack when %s opens a blade, so it is not hidden", async (_, open) => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "1" });
      const [workspace, details] = stack.blades.value;
      // the ref a blade slot holds must be reset, not swapped for a new one
      const workspaceRef = stack.getMaximizedRef(workspace.id);
      const detailsRef = stack.getMaximizedRef(details.id);
      stack.setMaximized(workspace.id, true);
      stack.setMaximized(details.id, true);

      await open(stack);

      expect(workspaceRef.value).toBe(false);
      expect(detailsRef.value).toBe(false);
      expect(stack.blades.value.some((b) => stack.isMaximized(b.id))).toBe(false);
    });

    it("coverCurrentBlade un-maximizes the others but the covered blade keeps its maximize", async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "1" });
      const [workspace, details] = stack.blades.value;
      const workspaceRef = stack.getMaximizedRef(workspace.id);
      const detailsRef = stack.getMaximizedRef(details.id);
      stack.setMaximized(workspace.id, true);
      stack.setMaximized(details.id, true);

      await stack.coverCurrentBlade({ name: "ProductDetails" });

      expect(workspaceRef.value).toBe(false);
      expect(detailsRef.value).toBe(true);
      const cover = stack.blades.value[stack.blades.value.length - 1];
      expect(stack.isMaximized(cover.id)).toBe(false);

      await stack.closeBlade(cover.id);
      expect(stack.blades.value.find((b) => b.id === details.id)?.visible).toBe(true);
      expect(stack.isMaximized(details.id)).toBe(true);
    });

    it("can maximize a blade again after a child was opened and closed", async () => {
      await stack.openWorkspace({ name: "Orders" });
      const workspaceId = stack.blades.value[0].id;
      stack.setMaximized(workspaceId, true);
      await stack.openBlade({ name: "OrderDetails" });
      await stack.closeBlade(stack.blades.value[1].id);

      stack.toggleMaximized(workspaceId);

      expect(stack.isMaximized(workspaceId)).toBe(true);
    });
  });

  // ── trailFor ───────────────────────────────────────────────────────────────

  describe("trailFor", () => {
    beforeEach(async () => {
      await stack.openWorkspace({ name: "Orders" });
      await stack.openBlade({ name: "OrderDetails", param: "1" });
      await stack.openBlade({ name: "ProductDetails", param: "2" });
    });

    it("returns the visible ancestors in order, with the real blade ids", () => {
      const [workspace, details, deepest] = stack.blades.value;

      expect(stack.trailFor(deepest.id)).toEqual([
        expect.objectContaining({ id: workspace.id, title: "Orders" }),
        expect.objectContaining({ id: details.id, title: "OrderDetails" }),
      ]);
    });

    it("uses the runtime title set via setBladeTitle over the blade name", () => {
      const [workspace, details, deepest] = stack.blades.value;
      stack.setBladeTitle(workspace.id, "All orders");
      stack.setBladeTitle(details.id, "Order #1042");

      expect(stack.trailFor(deepest.id).map((crumb) => crumb.title)).toEqual(["All orders", "Order #1042"]);
    });

    it("returns an empty trail for the workspace and for an unknown id", () => {
      expect(stack.trailFor(stack.blades.value[0].id)).toEqual([]);
      expect(stack.trailFor("nope")).toEqual([]);
    });

    it("skips a blade hidden by coverCurrentBlade", async () => {
      await stack.coverCurrentBlade({ name: "Settings" });
      const [workspace, details, hidden, covering] = stack.blades.value;

      expect(hidden.visible).toBe(false);
      expect(stack.trailFor(covering.id).map((crumb) => crumb.id)).toEqual([workspace.id, details.id]);
    });

    it("closes everything opened after the clicked crumb", async () => {
      const [, details, deepest] = stack.blades.value;
      const crumb = stack.trailFor(deepest.id).find((c) => c.id === details.id);

      await crumb?.clickHandler?.(details.id);

      expect(stack.blades.value).toHaveLength(2);
      expect(stack.activeBlade.value?.id).toBe(details.id);
    });
  });
});
