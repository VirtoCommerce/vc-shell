import { describe, it, expect, beforeEach, vi } from "vitest";
import { createNotificationStore, type NotificationStore } from "./store";
import { PushNotification } from "@core/api/platform";
import { NotificationTypeConfig } from "./types";

// Mock PushNotificationClient to avoid real HTTP calls
vi.mock("@core/api/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@core/api/platform")>();
  return {
    ...actual,
    PushNotificationClient: class MockPushNotificationClient {
      markAllAsRead = vi.fn().mockResolvedValue(undefined);
      searchPushNotification = vi.fn().mockResolvedValue({ notifyEvents: [] });
    },
  };
});

// Mock the notification imperative API; the real toast controller is used
vi.mock("@core/notifications/notification", () => {
  const notificationFn = vi.fn(() => "toast-id-1");
  notificationFn.success = vi.fn(() => "toast-id-s");
  notificationFn.error = vi.fn(() => "toast-id-e");
  notificationFn.warning = vi.fn(() => "toast-id-w");
  notificationFn.update = vi.fn();
  notificationFn.remove = vi.fn();
  return { notification: notificationFn };
});

import { notification } from "@core/notifications/notification";

function makePush(overrides: Record<string, unknown> = {}): PushNotification {
  return {
    id: "job-1",
    notifyType: "JobEvent",
    title: "Running",
    isNew: true,
    created: new Date(),
    ...overrides,
  } as PushNotification;
}

const progressConfig: NotificationTypeConfig = { toast: { mode: "progress" } };

describe("NotificationStore — progress toast after read", () => {
  let store: NotificationStore;

  beforeEach(() => {
    vi.clearAllMocks();
    store = createNotificationStore();
  });

  it("completes an open progress toast after markAllAsRead", async () => {
    store.registerType("JobEvent", progressConfig);
    store.ingest(makePush());
    expect(notification).toHaveBeenCalledTimes(1);
    expect(notification).toHaveBeenCalledWith("Running", expect.objectContaining({ timeout: false }));

    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "success", timeout: 5000 }),
    );
  });

  it("completes an open progress toast after markAsRead", () => {
    store.registerType("JobEvent", progressConfig);
    store.ingest(makePush());

    store.markAsRead(store.history.value[0]);
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "success", timeout: 5000 }),
    );
  });

  it("updates an open progress toast after markAllAsRead", async () => {
    store.registerType("JobEvent", progressConfig);
    store.ingest(makePush({ title: "Step 1" }));

    await store.markAllAsRead();
    store.ingest(makePush({ title: "Step 2" }));

    expect(notification.update).toHaveBeenCalledWith("toast-id-1", expect.objectContaining({ content: "Step 2" }));
    expect(notification).toHaveBeenCalledTimes(1);
  });

  it("uses completedType for a read progress notification", async () => {
    store.registerType("JobEvent", { toast: { mode: "progress", completedType: () => "warning" } });
    store.ingest(makePush());

    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "warning", timeout: 5000 }),
    );
  });

  it("completes a grouped progress toast after markAllAsRead", async () => {
    store.registerType("JobEvent", { groupBy: "jobType", toast: { mode: "progress" } });
    store.ingest(makePush({ jobType: "export" }));
    expect(notification).toHaveBeenCalledTimes(1);

    await store.markAllAsRead();
    store.ingest(makePush({ jobType: "export", title: "Done", finished: new Date() }));

    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "success", timeout: 5000 }),
    );
  });

  it("does not open a progress toast for an already read notification", () => {
    store.registerType("JobEvent", progressConfig);
    store.history.value = [makePush({ id: "job-2", isNew: false })];

    store.ingest(makePush({ id: "job-2", isNew: true }));

    expect(notification).not.toHaveBeenCalled();
  });

  it("stops following a progress notification once it completed", async () => {
    store.registerType("JobEvent", progressConfig);
    store.ingest(makePush());
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));
    expect(notification.update).toHaveBeenCalledTimes(1);

    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(notification).toHaveBeenCalledTimes(1);
    expect(notification.update).toHaveBeenCalledTimes(1);
  });

  it("does not repeat an auto toast for a read notification", async () => {
    store.registerType("AutoEvent", { toast: { mode: "auto" } });
    store.ingest(makePush({ id: "a-1", notifyType: "AutoEvent" }));
    expect(notification).toHaveBeenCalledTimes(1);

    await store.markAllAsRead();
    store.ingest(makePush({ id: "a-1", notifyType: "AutoEvent" }));

    expect(notification).toHaveBeenCalledTimes(1);
  });

  it("keeps a read progress notification read", async () => {
    store.registerType("JobEvent", progressConfig);
    store.ingest(makePush());
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(store.history.value[0].isNew).toBe(false);
    expect(store.realtime.value[0].isNew).toBe(false);
    expect(store.unreadCount.value).toBe(0);
  });

  it("does not notify subscribers for read frames", async () => {
    store.registerType("JobEvent", progressConfig);
    const handler = vi.fn();
    store.subscribe({ types: ["JobEvent"], handler });

    store.ingest(makePush());
    expect(handler).toHaveBeenCalledTimes(1);

    await store.markAllAsRead();
    store.ingest(makePush({ title: "Step 2" }));
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
