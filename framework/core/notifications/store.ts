import { type Ref, type ComputedRef, ref, computed } from "vue";
import { PushNotification, PushNotificationClient, PushNotificationSearchCriteria } from "@core/api/platform";
import { createLogger } from "@core/utilities";
import { NotificationTypeConfig, NotificationSubscription, EXCLUDED_NOTIFICATION_TYPES } from "./types";
import { createToastController, defaultIsComplete } from "./toast-controller";

const logger = createLogger("notification-store");

export interface NotificationStoreOptions {
  /** Injected toast handler. Defaults to createToastController().handle */
  toastHandle?: (msg: PushNotification, config: NotificationTypeConfig) => void;
}

export interface NotificationStore {
  // State
  readonly registry: Map<string, NotificationTypeConfig>;
  readonly history: Ref<PushNotification[]>;
  readonly realtime: Ref<PushNotification[]>;

  // Computed
  readonly unreadCount: ComputedRef<number>;
  readonly hasUnread: ComputedRef<boolean>;

  // Actions
  registerType(type: string, config: NotificationTypeConfig): void;
  ingest(message: PushNotification, opts?: { broadcast?: boolean }): void;
  markAsRead(message: PushNotification): void;
  markAllAsRead(): Promise<void>;
  loadHistory(take?: number): Promise<void>;
  subscribe(opts: {
    types: string[];
    filter?: (msg: PushNotification) => boolean;
    handler?: (msg: PushNotification) => void;
  }): () => void;
  getByType(type: string): PushNotification[];
  setBroadcastFilter(fn: (msg: PushNotification) => boolean): void;
  clearBroadcastFilter(): void;
}

export function createNotificationStore(options?: NotificationStoreOptions): NotificationStore {
  const registry = new Map<string, NotificationTypeConfig>();
  const history = ref<PushNotification[]>([]);
  const realtime = ref<PushNotification[]>([]);
  const subscribers = new Map<number, NotificationSubscription>();
  let subscriberCounter = 0;
  const broadcastFilter = ref<((msg: PushNotification) => boolean) | null>(null);
  let broadcastFilterWarned = false;

  const toastHandle = options?.toastHandle ?? createToastController().handle;
  // Ids whose progress toast was opened while unread and has not completed yet.
  // Frames for these ids keep reaching the toast handler after the entry is marked read.
  const openProgressToastIds = new Set<string>();
  const notificationsClient = new PushNotificationClient();

  // --- Computed ---

  const unreadCount = computed(() => history.value.filter((n) => n.isNew).length);

  const hasUnread = computed(() => unreadCount.value > 0);

  // --- Actions ---

  function registerType(type: string, config: NotificationTypeConfig) {
    registry.set(type, config);
  }

  function ingest(message: PushNotification, opts?: { broadcast?: boolean }) {
    if (opts?.broadcast) {
      if (broadcastFilter.value) {
        if (!broadcastFilter.value(message)) return;
      } else if (import.meta.env.DEV && !broadcastFilterWarned) {
        broadcastFilterWarned = true;
        logger.warn(
          "Broadcast notifications received without a filter. " +
            "Call useBroadcastFilter() in your App.vue to filter by creator/seller. " +
            "See: MIGRATION_GUIDE.md#broadcast-filter",
        );
      }
    }

    if (message.notifyType && EXCLUDED_NOTIFICATION_TYPES.includes(message.notifyType)) {
      return;
    }

    // Upsert into history
    let effectiveIsNew = message.isNew;
    const existingIdx = history.value.findIndex((x) => x.id === message.id);
    if (existingIdx !== -1) {
      const existing = history.value[existingIdx];
      effectiveIsNew = existing.isNew; // preserve read state
      Object.assign(existing, message);
      existing.isNew = effectiveIsNew;
    } else {
      history.value.push({ ...message } as PushNotification);
    }

    // Upsert into realtime
    const existingRtIdx = realtime.value.findIndex((x) => x.id === message.id);
    if (existingRtIdx !== -1) {
      const existingRt = realtime.value[existingRtIdx];
      Object.assign(existingRt, message);
      existingRt.isNew = effectiveIsNew;
    } else {
      realtime.value.push({ ...message } as PushNotification);
    }

    // Toast (Level 1: always-on) — use stored isNew, not incoming.
    // A read entry opens no new toast, but a progress toast already on screen keeps updating until it completes.
    const config = message.notifyType ? registry.get(message.notifyType) : undefined;
    const progressToast = config?.toast && config.toast.mode === "progress" ? config.toast : undefined;
    const hasOpenProgressToast = !!message.id && openProgressToastIds.has(message.id);
    if (config && (effectiveIsNew || hasOpenProgressToast)) {
      toastHandle(message, config);
      if (progressToast && message.id) {
        if ((progressToast.isComplete ?? defaultIsComplete)(message)) {
          openProgressToastIds.delete(message.id);
        } else {
          openProgressToastIds.add(message.id);
        }
      }
    }

    // Notify subscribers (Level 2: blade-level) — use stored isNew
    if (effectiveIsNew && message.notifyType) {
      for (const sub of subscribers.values()) {
        if (!sub.types.includes(message.notifyType)) continue;
        if (sub.filter && !sub.filter(message)) continue;
        sub.handler?.(message);
      }
    }
  }

  function markAsRead(message: PushNotification) {
    const inHistory = history.value.find((x) => x.id === message.id);
    if (inHistory) inHistory.isNew = false;

    const inRealtime = realtime.value.find((x) => x.id === message.id);
    if (inRealtime) inRealtime.isNew = false;
  }

  async function markAllAsRead() {
    // Local update — always applied regardless of server response
    history.value.forEach((x) => {
      x.isNew = false;
    });
    realtime.value.forEach((x) => {
      x.isNew = false;
    });

    try {
      await notificationsClient.markAllAsRead();
    } catch (e) {
      // Server failure is non-critical — local state stays "read"
      // Next loadHistory() will reconcile with server state
      logger.error("markAllAsRead failed:", e);
    }
  }

  async function loadHistory(take = 10) {
    try {
      // Unread first, so every unread notification the badge should count fits in the loaded window ahead of read ones
      const criteria: PushNotificationSearchCriteria = { take, sort: "isNew:desc;created:desc" };
      const result = await notificationsClient.searchPushNotification(criteria);
      history.value = result.notifyEvents ?? [];
    } catch (e) {
      logger.error("loadHistory failed:", e);
      throw e;
    }
  }

  function subscribe(opts: {
    types: string[];
    filter?: (msg: PushNotification) => boolean;
    handler?: (msg: PushNotification) => void;
  }): () => void {
    const id = ++subscriberCounter;
    subscribers.set(id, { id, ...opts });
    return () => {
      subscribers.delete(id);
    };
  }

  function getByType(type: string): PushNotification[] {
    return history.value.filter((n) => n.notifyType === type);
  }

  function setBroadcastFilter(fn: (msg: PushNotification) => boolean) {
    broadcastFilter.value = fn;
  }

  function clearBroadcastFilter() {
    broadcastFilter.value = null;
  }

  return {
    // State
    registry,
    history,
    realtime,

    // Computed
    unreadCount,
    hasUnread,

    // Actions
    registerType,
    ingest,
    markAsRead,
    markAllAsRead,
    loadHistory,
    subscribe,
    getByType,
    setBroadcastFilter,
    clearBroadcastFilter,
  };
}
