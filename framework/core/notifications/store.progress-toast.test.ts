import { describe, it, expect, beforeEach, vi } from "vitest";
import { createNotificationStore } from "./store";
import { PushNotification } from "@core/api/platform";

// Mock the imperative toast API so the real toast controller can be observed
vi.mock("@core/notifications/notification", () => {
  const notificationFn = vi.fn(() => "toast-id-1");
  notificationFn.success = vi.fn(() => "toast-id-s");
  notificationFn.error = vi.fn(() => "toast-id-e");
  notificationFn.warning = vi.fn(() => "toast-id-w");
  notificationFn.update = vi.fn();
  notificationFn.remove = vi.fn();
  return { notification: notificationFn };
});

// Avoid real HTTP calls from markAllAsRead()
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

import { notification } from "@core/notifications/notification";

function makePush(overrides: Partial<PushNotification> & Record<string, unknown> = {}): PushNotification {
  return {
    id: "j1",
    notifyType: "Job",
    title: "Running",
    isNew: true,
    created: new Date(),
    ...overrides,
  } as PushNotification;
}

describe("NotificationStore — progress toast after mark as read", () => {
  let store: ReturnType<typeof createNotificationStore>;

  beforeEach(() => {
    vi.clearAllMocks();
    // No toastHandle: the store uses the real toast controller
    store = createNotificationStore();
  });

  it("AC1: completes the open progress toast when the finishing frame arrives after markAllAsRead()", async () => {
    store.registerType("Job", { toast: { mode: "progress" } });

    store.ingest(makePush({ title: "Running" }));
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(notification).toHaveBeenCalledTimes(1);
    expect(notification).toHaveBeenCalledWith("Running", expect.objectContaining({ timeout: false }));
    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "success", timeout: 5000, content: "Done" }),
    );
  });

  it("AC2: after markAsRead(entry), intermediate frames update the toast and completion uses completedType", () => {
    store.registerType("Job", {
      toast: { mode: "progress", completedType: () => "warning" },
    });

    store.ingest(makePush({ title: "Running" }));
    store.markAsRead(store.history.value[0]);
    store.ingest(makePush({ title: "Half way" }));
    store.ingest(makePush({ title: "Done with warnings", finished: new Date() }));

    expect(notification).toHaveBeenCalledTimes(1);
    expect(notification.update).toHaveBeenNthCalledWith(
      1,
      "toast-id-1",
      expect.objectContaining({ content: "Half way" }),
    );
    expect(notification.update).toHaveBeenNthCalledWith(
      2,
      "toast-id-1",
      expect.objectContaining({ type: "warning", timeout: 5000 }),
    );
  });

  it("AC3: works for a grouped progress type", async () => {
    store.registerType("Job", { toast: { mode: "progress" }, groupBy: "jobId" });

    store.ingest(makePush({ id: "m1", jobId: "j1", title: "Running" }));
    await store.markAllAsRead();
    store.ingest(makePush({ id: "m1", jobId: "j1", title: "Done", finished: new Date() }));

    expect(notification).toHaveBeenCalledTimes(1);
    expect(notification.update).toHaveBeenCalledWith(
      "toast-id-1",
      expect.objectContaining({ type: "success", timeout: 5000 }),
    );
  });

  it("AC4: a completed toast is not reopened by a later frame for the same read id", async () => {
    store.registerType("Job", { toast: { mode: "progress" } });

    store.ingest(makePush({ title: "Running" }));
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));
    store.ingest(makePush({ title: "Running again" }));

    expect(notification).toHaveBeenCalledTimes(1);
  });

  it("AC-compat1a: a read progress frame with no open toast opens nothing", () => {
    store.registerType("Job", { toast: { mode: "progress" } });

    store.ingest(makePush({ isNew: false, title: "Running" }));

    expect(notification).not.toHaveBeenCalled();
    expect(notification.update).not.toHaveBeenCalled();
  });

  it("AC-compat1b: an auto-type entry marked read shows its toast only once", () => {
    store.registerType("Info", { toast: { mode: "auto", severity: "info" } });

    store.ingest(makePush({ id: "a1", notifyType: "Info", title: "Hello" }));
    store.markAsRead(store.history.value[0]);
    store.ingest(makePush({ id: "a1", notifyType: "Info", title: "Hello again" }));

    expect(notification).toHaveBeenCalledTimes(1);
  });

  it("AC-compat2: the read state and the latest title are kept", async () => {
    store.registerType("Job", { toast: { mode: "progress" } });

    store.ingest(makePush({ title: "Running" }));
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(store.history.value).toHaveLength(1);
    expect(store.history.value[0].isNew).toBe(false);
    expect(store.history.value[0].title).toBe("Done");
    expect(store.unreadCount.value).toBe(0);
  });

  it("AC-compat3: subscribers are not called for frames after the entry is read, even while the toast is open", async () => {
    store.registerType("Job", { toast: { mode: "progress" } });
    const handler = vi.fn();
    store.subscribe({ types: ["Job"], handler });

    store.ingest(makePush({ title: "Running" }));
    store.markAsRead(store.history.value[0]);
    store.ingest(makePush({ title: "Half way" }));
    await store.markAllAsRead();
    store.ingest(makePush({ title: "Done", finished: new Date() }));

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
