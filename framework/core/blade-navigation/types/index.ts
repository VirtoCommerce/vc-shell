import { Router } from "vue-router";
import { Component, Ref, InjectionKey, ComputedRef, VNode } from "vue";
import type { MenuItemConfig, MenuItemBadgeConfig } from "@core/types/menu-types";
import type { Breadcrumbs } from "@core/types/breadcrumbs";

export type CoreDynamicBladeComponentProps = {
  model?: any;
  composables?: any;
};

// ─── defineBlade types ────────────────────────────────────────────────────────

/**
 * Menu item configuration for defineBlade().
 * Clean subset of MenuItemConfig — deprecated fields (group, groupIcon, inGroupPriority) excluded.
 */
export interface BladeMenuItemConfig {
  title: string;
  icon: string;
  priority: number;
  groupConfig?: {
    id: string;
    title?: string;
    icon?: string;
    priority?: number;
    permissions?: string | string[];
    badge?: MenuItemBadgeConfig;
  };
  permissions?: string | string[];
  badge?: MenuItemBadgeConfig;
}

/**
 * Full blade definition passed to defineBlade().
 * Includes `name` — the Vite plugin splits it: name → defineOptions, rest → registry.
 */
export interface BladeDefinition {
  name: string;
  url?: `/${string}`;
  isWorkspace?: boolean;
  routable?: boolean;
  permissions?: string | string[];
  menuItem?: BladeMenuItemConfig;
}

/**
 * Blade config stored in the global registry (BladeDefinition minus name).
 */
export type BladeConfig = Omit<BladeDefinition, "name">;

// ─── Adapter stubs (kept for backward compatibility in adapter layer) ────────
// These are simplified stubs of the former complex deprecated types.
// New code should NOT use them — use BladeDescriptor / BladeOpenEvent / useBlade() instead.

/** @deprecated Stub — use `Record<string, any>` or blade's own exposed type */
export type CoreBladeExposed = Record<string, any>;

/** @deprecated Stub — use `useBlade().callParent()` instead of `parent:call` events */
export interface IParentCallArgs {
  method: string;
  args?: unknown;
  callback?: (args: unknown) => void;
}

/** @deprecated Stub — use `Component` directly */

export type BladeInstanceConstructor<_T extends Component = Component> = Component & {
  menuItem?: MenuItemConfig;
  [key: string]: any;
};

/** @deprecated Stub — use `BladeOpenEvent` instead */
export interface IBladeEvent<T extends Component = Component> {
  blade: BladeInstanceConstructor<T> | { name: string } | undefined;
  options?: Record<string, any>;
  param?: string;
  onOpen?: () => void;
  onClose?: () => void;
  replaceCurrentBlade?: boolean;
}

export interface BladeNavigationPlugin {
  router: Router;
}

/** @deprecated Stub — use blade registry data instead */
export interface BladeRoutesRecord {
  component: Component;
  name: string;
  isWorkspace: boolean;
  route: string;
}

/** @deprecated Stub — used only in adapter shims, not real VNodes */
export interface BladeVNode {
  props: {
    navigation: {
      onOpen?: () => void;
      onClose?: () => void;
      onBeforeClose?: () => Promise<boolean | undefined>;
      error?: Ref<Error | null>;
      instance: CoreBladeExposed | undefined | null;
      idx: number;
      isVisible?: boolean;
    };
    param?: string;
    options?: Record<string, any>;
    expanded?: boolean;
    closable?: boolean;
  };
  type: { name?: string; url?: string; [key: string]: any };
}

// ─── New Blade Navigation Types (BladeStack architecture) ─────────────────────

/**
 * Plain data descriptor for a blade instance in the stack. Purely reactive data.
 */
export interface BladeDescriptor {
  /** Unique per open blade instance (generated at open time) */
  id: string;
  /** Registered component name (e.g. "OrderDetails") from defineOptions */
  name: string;
  /** URL segment (e.g. "/order") from defineOptions — used for URL construction */
  url?: string;
  /** Entity ID — appears in URL path */
  param?: string;
  /** Small key-value pairs — serialized to URL query params */
  query?: Record<string, string>;
  /** Large context data — stored in history.state only, not in URL */
  options?: Record<string, unknown>;
  /** ID of the blade that opened this one (undefined for workspace) */
  parentId?: string;
  /** Whether this blade is currently visible */
  visible: boolean;
  /** Error state for this blade */
  error?: unknown;
  /** Blade title — populated at runtime by VcBlade via setBladeTitle() */
  title?: string;
}

/**
 * Event object for opening a blade.
 * Used by BladeStack.openBlade, openWorkspace, replaceCurrentBlade.
 */
export interface BladeOpenEvent {
  /** Registered component name — resolved via BladeRegistry */
  name: string;
  /** Entity ID for the blade */
  param?: string;
  /** Small key-value pairs for URL query */
  query?: Record<string, string>;
  /** Large context data — stored in history.state only */
  options?: Record<string, unknown>;
  /** Called after the blade is opened */
  onOpen?: () => void;
  /** Called after the blade is closed */
  onClose?: () => void;
  /** If true, replaces current blade instead of opening a new one */
  replaceCurrentBlade?: boolean;
}

/**
 * Result of parsing a blade URL into its segments.
 */
export interface ParsedBladeUrl {
  /** Workspace URL segment (e.g. "orders") */
  workspaceUrl?: string;
  /** Child blade URL segment (e.g. "order") */
  bladeUrl?: string;
  /** Entity ID from the URL path */
  param?: string;
}

/**
 * Where the blade stack writes the URL after a navigation action.
 *
 * The stack decides when to sync and which verb to use; the sink resolves the
 * location and talks to the router, keeping the router (and the tenant prefix
 * only it knows) out of the stack. `createRouterUrlSink` in `utils/urlSync.ts`
 * is the router-backed implementation.
 */
export interface UrlSink {
  /** Push a history entry for the stack's current URL (blade opened). */
  push(): void;
  /** Replace the current history entry with the stack's current URL (blade closed). */
  replace(): void;
}

/** Sink for stacks with no router: Storybook, standalone mounts, unit tests. */
export const NOOP_URL_SINK: UrlSink = Object.freeze({
  push: () => {},
  replace: () => {},
});

/**
 * Public interface for the BladeStack state machine.
 */
export interface IBladeStack {
  /** The workspace blade (first in stack) */
  readonly workspace: ComputedRef<BladeDescriptor | undefined>;
  /** All blades in the stack (including workspace at [0]) */
  readonly blades: ComputedRef<readonly BladeDescriptor[]>;
  /** The last visible blade */
  readonly activeBlade: ComputedRef<BladeDescriptor | undefined>;

  /** Switch to a different workspace — closes all existing blades, respecting their guards */
  openWorkspace(event: BladeOpenEvent): Promise<void>;
  /** Open a new blade as a child of the active blade */
  openBlade(event: BladeOpenEvent & { parentId?: string }): Promise<void>;
  /**
   * Close a blade by ID. Returns true if close was prevented by a guard.
   * `force` skips the blade's own before-close guard; its children's guards still run.
   */
  closeBlade(bladeId: string, options?: { force?: boolean }): Promise<boolean>;
  /** Replace the current active blade — destroys old, creates new at same position */
  replaceCurrentBlade(event: BladeOpenEvent & { parentId?: string }): Promise<void>;
  /** Cover the current blade — hides it and opens a new blade on top (closing reveals the hidden blade) */
  coverCurrentBlade(event: BladeOpenEvent & { parentId?: string }): Promise<void>;
  /** Close all children of a blade (deepest first, respecting guards). Returns true if a guard prevented the close. */
  closeChildren(parentId: string): Promise<boolean>;

  /**
   * Register a before-close guard for a blade.
   *
   * Return `true` to prevent close, `false` to allow. The legacy `onBeforeClose`
   * callback is inverted; `useBladeNavigationAdapter.ts` handles that.
   */
  registerBeforeClose(bladeId: string, guard: () => Promise<boolean>): void;
  /** Unregister a before-close guard */
  unregisterBeforeClose(bladeId: string): void;

  /** Set an error on a blade */
  setBladeError(bladeId: string, error: unknown): void;
  /** Clear a blade's error */
  clearBladeError(bladeId: string): void;

  /** Update a blade's title (called by VcBlade when title prop changes) */
  setBladeTitle(bladeId: string, title: string | undefined): void;

  /**
   * Breadcrumb trail for a blade: visible ancestors, outermost first, with blade id
   * and runtime title (falling back to the blade name). Reads `blades`, so call it
   * inside a computed. Clicking a crumb closes everything opened after that blade.
   */
  trailFor(bladeId: string): Breadcrumbs[];

  /**
   * Merge a patch into a blade's URL query. Keys with an empty-string (or
   * nullish) value are removed. Used to persist table view state (sort/search/
   * page) so `buildUrlFromStack` includes it on the next URL sync.
   */
  updateBladeQuery(bladeId: string, patch: Record<string, string>): void;

  /** Get the stable per-blade maximized ref, creating it (defaulted to `false`) on first access */
  getMaximizedRef(id: string): Ref<boolean>;
  /** Whether a blade is currently maximized */
  isMaximized(id: string): boolean;
  /** Set a blade's maximized state */
  setMaximized(id: string, value: boolean): void;
  /** Toggle a blade's maximized state */
  toggleMaximized(id: string): void;

  /** Close every blade, the workspace included; false when one refused (then nothing closes). Used by the router guard */
  _closeAll(): Promise<boolean>;

  /** Restore stack from descriptors (used by HistoryManager — bypasses guards) */
  _restoreStack(descriptors: BladeDescriptor[]): void;
}

/**
 * Public interface for inter-blade messaging.
 */
export interface IBladeMessaging {
  /** Expose methods to child blades */
  exposeToChildren(bladeId: string, methods: Record<string, (...args: any[]) => any>): void;
  /** Call a method exposed by the parent blade */
  callParent<T = unknown>(callerBladeId: string, method: string, args?: unknown): Promise<T>;
  /** Remove all exposed methods for a blade (cleanup on close) */
  cleanup(bladeId: string): void;
}

// ─── Injection Keys for new BladeStack architecture ───────────────────────────

export const BladeStackKey: InjectionKey<IBladeStack> = Symbol("BladeStack");
export const BladeMessagingKey: InjectionKey<IBladeMessaging> = Symbol("BladeMessaging");
export const BladeDescriptorKey: InjectionKey<ComputedRef<BladeDescriptor>> = Symbol("BladeDescriptor");
export const BladeMaximizedKey: InjectionKey<Ref<boolean>> = Symbol("BladeMaximized");

/**
 * Per-blade rendering state — view concerns that VcBladeSlot owns and that must
 * NOT live on the immutable BladeDescriptor (which is plain stack data).
 * Read this instead of `descriptor.maximized` / `descriptor.breadcrumbs`.
 */
export interface BladeRenderingState {
  /** Whether this blade is maximized (fullscreen) */
  maximized: boolean;
  /** Navigation breadcrumbs shown in the blade header */
  breadcrumbs?: Breadcrumbs[];
}

export const BladeRenderingStateKey: InjectionKey<ComputedRef<BladeRenderingState>> = Symbol("BladeRenderingState");
export const BladeDataKey: InjectionKey<ComputedRef<Record<string, unknown>> | Ref<Record<string, unknown>>> =
  Symbol("BladeData");

// ─── Blade Banners ────────────────────────────────────────────────────────────

/**
 * A banner displayed at the top of a blade (between header and toolbar).
 * Used for error, warning, info, and success messages.
 */
export interface IBladeBanner {
  /** Unique identifier (auto-generated by addBanner) */
  id: string;
  /** Visual variant — determines color scheme and default icon */
  variant: "danger" | "warning" | "info" | "success";
  /** Plain text message */
  message?: string;
  /** Custom render function for complex content (takes priority over message) */
  render?: () => VNode;
  /** Whether the user can dismiss this banner (default: false) */
  dismissible?: boolean;
  /** Override the default variant icon (lucide icon name) */
  icon?: string;
  /** Optional action button displayed on the right */
  action?: {
    label: string;
    handler: () => void;
  };
  /** @internal System banners (error/modified) — protected from clearBanners() */
  _system?: boolean;
}

export const BladeBannersKey: InjectionKey<Ref<IBladeBanner[]>> = Symbol("BladeBanners");
