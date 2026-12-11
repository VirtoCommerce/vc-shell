import {
  inject,
  computed,
  hasInjectionContext,
  provide,
  ref,
  isRef,
  watch,
  type ComputedRef,
  type MaybeRef,
} from "vue";
import {
  BladeDescriptorKey,
  BladeStackKey,
  BladeMessagingKey,
  BladeDataKey,
  BladeBannersKey,
} from "@core/blade-navigation/types";
import type { BladeOpenEvent, IBladeStack, IBladeBanner } from "@core/blade-navigation/types";
export type { IBladeBanner } from "@core/blade-navigation/types";
import { bladeStackInstance, bladeMessagingInstance } from "@core/blade-navigation/singletons";
import { BladeCloseCancelledError } from "@core/blade-navigation/closeCancelled";

export interface UseBladeReturn<TOptions = Record<string, unknown>> {
  // Identity (read-only) — runtime error outside blade context
  readonly id: ComputedRef<string>;
  readonly param: ComputedRef<string | undefined>;
  /** param of the direct child blade opened from this blade, or undefined. */
  readonly activeChildParam: ComputedRef<string | undefined>;
  readonly options: ComputedRef<TOptions | undefined>;
  readonly query: ComputedRef<Record<string, string> | undefined>;
  readonly closable: ComputedRef<boolean>;
  readonly expanded: ComputedRef<boolean>;
  readonly name: ComputedRef<string>;
  /** @deprecated Use `defineBladeContext()` instead */
  provideBladeData(data: MaybeRef<Record<string, unknown>>): void;
  // Navigation — works everywhere
  openBlade(event: BladeOpenEvent & { isWorkspace?: boolean }): Promise<void>;
  // Actions — runtime error outside blade context
  /**
   * Closes this blade. Resolves to true when a guard kept it open. With `force: true` the
   * blade's own before-close guard is skipped (no unsaved-changes question), for example
   * right after a save or delete; child blades still ask.
   */
  closeSelf(options?: { force?: boolean }): Promise<boolean>;
  /**
   * Closes the child blades, then runs the action. If the user keeps a child open (unsaved
   * changes), the action does not run. Ask for confirmation inside the action, so the
   * unsaved-changes question comes first. Resolves to true when the action ran.
   */
  closeChildren(action: () => unknown): Promise<boolean>;
  /**
   * Closes the child blades. If the user keeps one open (unsaved changes), it rejects with
   * BladeCloseCancelledError, so the code after it (delete, reload) does not run; vc-shell
   * treats that rejection as a cancel and shows no error. That rejection is a safety net for
   * code written before closeChildren(action); new code passes the action.
   */
  closeChildren(): Promise<void>;
  replaceWith(event: BladeOpenEvent): Promise<void>;
  coverWith(event: BladeOpenEvent): Promise<void>;
  // Communication — runtime error outside blade context
  callParent<T = unknown>(method: string, args?: unknown): Promise<T>;

  exposeToChildren(methods: Record<string, (...args: any[]) => any>): void;
  // Guards — runtime error outside blade context
  onBeforeClose(guard: () => Promise<boolean>): void;
  // Lifecycle — runtime error outside blade context
  onActivated(callback: () => void): void;
  onDeactivated(callback: () => void): void;
  // Error management — runtime error outside blade context
  setError(error: unknown): void;
  clearError(): void;
  // Banner management — runtime error outside blade context
  addBanner(options: Omit<IBladeBanner, "id" | "_system">): string;
  removeBanner(id: string): void;
  clearBanners(): void;
}

const CONTEXT_ERROR_SUFFIX =
  "useBlade() was called outside a blade. Navigation methods (openBlade) work everywhere, " +
  "but blade-specific methods require the component to be rendered inside VcBladeSlot.";

function requireContext(method: string): never {
  throw new Error(`[vc-shell] ${method} requires blade context.\n${CONTEXT_ERROR_SUFFIX}`);
}

/**
 * Unified blade composable — works **everywhere**.
 *
 * Inside a blade (rendered by VcBladeSlot): full API — identity, navigation,
 * communication, guards, error management.
 *
 * Outside a blade (dashboard cards, notification templates, composables):
 * navigation methods (openBlade) work via singletons; blade-specific methods
 * throw a descriptive runtime error on invocation.
 *
 * @example Inside blade
 * ```ts
 * const { id, param, openBlade, closeSelf, callParent } = useBlade();
 * openBlade({ name: "OrderDetails", param: orderId });
 * const result = await callParent("reload");
 * closeSelf();
 * ```
 *
 * @example Outside blade (dashboard card)
 * ```ts
 * const { openBlade } = useBlade();
 * openBlade({ name: "OrderDetails", param: orderId });
 * ```
 */
export function useBlade<TOptions = Record<string, unknown>>(): UseBladeReturn<TOptions> {
  // Navigation — always available via inject (preferred) or singletons (fallback)
  const _stack: IBladeStack | undefined =
    (hasInjectionContext() ? inject(BladeStackKey, undefined) : undefined) ?? bladeStackInstance;
  const _messaging =
    (hasInjectionContext() ? inject(BladeMessagingKey, undefined) : undefined) ?? bladeMessagingInstance;

  if (!_stack || !_messaging) {
    throw new Error(
      "[vc-shell] useBlade() failed: BladeStack or BladeMessaging not available. " +
        "Ensure BladeNavigationPlugin (plugin-v2) is installed.",
    );
  }

  // After the guard above, these are guaranteed non-null
  const bladeStack = _stack;
  const messaging = _messaging;

  // Blade context — optional (via inject, no error if missing)
  const descriptor = hasInjectionContext() ? inject(BladeDescriptorKey, undefined) : undefined;

  // Blade banners — optional (via inject, no error if missing)
  const bannersRef = hasInjectionContext() ? inject(BladeBannersKey, undefined) : undefined;

  // ── Identity (read-only) ────────────────────────────────────────────────
  const id = computed(() => {
    if (!descriptor) requireContext("id");
    return descriptor!.value.id;
  });
  const param = computed(() => {
    if (!descriptor) requireContext("param");
    return descriptor!.value.param;
  });
  const options = computed(() => {
    if (!descriptor) requireContext("options");
    return descriptor!.value.options as TOptions | undefined;
  });
  const query = computed(() => {
    if (!descriptor) requireContext("query");
    return descriptor!.value.query;
  });
  const closable = computed(() => {
    if (!descriptor) requireContext("closable");
    return descriptor!.value.parentId !== undefined;
  });
  const expanded = computed(() => {
    if (!descriptor) requireContext("expanded");
    const active = bladeStack.activeBlade.value;
    return active?.id === descriptor!.value.id;
  });
  const name = computed(() => {
    if (!descriptor) requireContext("name");
    return descriptor!.value.name;
  });

  // param of the direct child blade (the entity currently open from this blade).
  // Reactive over the stack and reload-safe: on reload the child blade is
  // restored with its param. Returns undefined outside blade context.
  const activeChildParam = computed<string | undefined>(() => {
    if (!descriptor) return undefined;
    const selfId = descriptor.value.id;
    return bladeStack.blades.value.find((b) => b.parentId === selfId)?.param;
  });

  // ── Blade Data ──────────────────────────────────────────────────────────

  let _bladeDataProvided = false;

  function provideBladeData(data: MaybeRef<Record<string, unknown>>): void {
    if (_bladeDataProvided) {
      console.warn(
        "[vc-shell] provideBladeData() called more than once in the same blade. " + "Only the first call takes effect.",
      );
      return;
    }
    _bladeDataProvided = true;

    const reactiveData = isRef(data) ? data : ref(data);
    provide(BladeDataKey, reactiveData);
  }

  // ── Navigation (works everywhere) ─────────────────────────────────────

  async function openBlade(event: BladeOpenEvent & { isWorkspace?: boolean }): Promise<void> {
    const { isWorkspace, ...bladeEvent } = event;

    if (isWorkspace) {
      // Workspace: close all blades, open as root
      await bladeStack.openWorkspace(bladeEvent);
    } else {
      const parentId = descriptor?.value.id;
      if (parentId) {
        // Inside blade: open as child
        await bladeStack.openBlade({ ...bladeEvent, parentId });
      } else {
        // Outside blade: open with active blade as parent (or workspace)
        await bladeStack.openBlade(bladeEvent);
      }
    }
  }

  // ── Actions ──────────────────────────────────────────────────────────────

  async function closeSelf(options?: { force?: boolean }): Promise<boolean> {
    if (!descriptor) requireContext("closeSelf()");
    return bladeStack.closeBlade(descriptor!.value.id, options);
  }

  function closeChildren(action: () => unknown): Promise<boolean>;
  function closeChildren(): Promise<void>;
  async function closeChildren(action?: () => unknown): Promise<boolean | void> {
    if (!descriptor) requireContext("closeChildren()");
    const kept = await bladeStack.closeChildren(descriptor!.value.id);
    if (action) {
      if (kept) return false;
      await action();
      return true;
    }
    // Without an action, stop the caller: its next line usually deletes or overwrites the record
    if (kept) throw new BladeCloseCancelledError();
  }

  async function replaceWith(event: BladeOpenEvent): Promise<void> {
    if (!descriptor) requireContext("replaceWith()");
    await bladeStack.replaceCurrentBlade({
      ...event,
      parentId: descriptor!.value.parentId,
    });
  }

  async function coverWith(event: BladeOpenEvent): Promise<void> {
    if (!descriptor) requireContext("coverWith()");
    await bladeStack.coverCurrentBlade({
      ...event,
      parentId: descriptor!.value.parentId,
    });
  }

  // ── Communication ───────────────────────────────────────────────────────

  async function callParent<T = unknown>(method: string, args?: unknown): Promise<T> {
    if (!descriptor) requireContext("callParent()");
    return messaging.callParent<T>(descriptor!.value.id, method, args);
  }

  function exposeToChildren(methods: Record<string, (...args: any[]) => any>): void {
    if (!descriptor) requireContext("exposeToChildren()");
    messaging.exposeToChildren(descriptor!.value.id, methods);
  }

  // ── Guards ───────────────────────────────────────────────────────────────

  function onBeforeClose(guard: () => Promise<boolean>): void {
    if (!descriptor) requireContext("onBeforeClose()");
    bladeStack.registerBeforeClose(descriptor!.value.id, guard);
  }

  // ── Error management ────────────────────────────────────────────────────

  function setError(error: unknown): void {
    if (!descriptor) requireContext("setError()");
    bladeStack.setBladeError(descriptor!.value.id, error);
  }

  function clearError(): void {
    if (!descriptor) requireContext("clearError()");
    bladeStack.clearBladeError(descriptor!.value.id);
  }

  // ── Banner management ─────────────────────────────────────────────────

  let _bannerCounter = 0;

  function addBanner(options: Omit<IBladeBanner, "id" | "_system">): string {
    if (!bannersRef) requireContext("addBanner()");
    const id = `banner-${descriptor!.value.id}-${++_bannerCounter}`;
    bannersRef!.value.push({
      ...options,
      id,
      dismissible: options.dismissible ?? false,
    });
    return id;
  }

  function removeBanner(id: string): void {
    if (!bannersRef) requireContext("removeBanner()");
    bannersRef!.value = bannersRef!.value.filter((b) => b.id !== id);
  }

  function clearBanners(): void {
    if (!bannersRef) requireContext("clearBanners()");
    bannersRef!.value = bannersRef!.value.filter((b) => b._system);
  }

  // ── Lifecycle hooks ─────────────────────────────────────────────────────

  let _activatedRegistered = false;
  let _deactivatedRegistered = false;

  function onActivated(callback: () => void): void {
    if (!descriptor) requireContext("onActivated()");
    if (_activatedRegistered) {
      console.warn("[useBlade] onActivated() already registered in this blade.");
      return;
    }
    _activatedRegistered = true;
    watch(expanded, (val) => {
      if (val) callback();
    });
  }

  function onDeactivated(callback: () => void): void {
    if (!descriptor) requireContext("onDeactivated()");
    if (_deactivatedRegistered) {
      console.warn("[useBlade] onDeactivated() already registered in this blade.");
      return;
    }
    _deactivatedRegistered = true;
    watch(expanded, (val) => {
      if (!val) callback();
    });
  }

  return {
    id,
    param,
    activeChildParam,
    options,
    query,
    closable,
    expanded,
    name,
    provideBladeData,
    openBlade,
    closeSelf,
    closeChildren,
    replaceWith,
    coverWith,
    callParent,
    exposeToChildren,
    onBeforeClose,
    onActivated,
    onDeactivated,
    setError,
    clearError,
    addBanner,
    removeBanner,
    clearBanners,
  };
}
