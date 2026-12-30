import { createApp, nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import piniaPersistedstate from "pinia-plugin-persistedstate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStatusStore } from "./status";
import { useSettingsStore } from "./settings";

vi.mock("@/composables/useToast", () => ({ toast: { error: vi.fn() } }));

/**
 * 初始化带持久化插件的 Pinia 与本地存储
 * @param savedPlayer - 预置在 localStorage 的 player 配置
 * @returns Pinia 实例
 */
const setupPinia = (savedPlayer?: Record<string, unknown>) => {
  localStorage.clear();
  if (savedPlayer) {
    localStorage.setItem("settings", JSON.stringify({ player: savedPlayer }));
  }
  Object.assign(window, {
    api: {
      config: { getAll: vi.fn(async () => ({})), set: vi.fn(async () => {}) },
      desktopLyric: { onConfigChange: vi.fn(() => () => {}) },
      dynamicIsland: { onConfigChange: vi.fn(() => () => {}) },
      window: {
        onDesktopLyricVisibilityChange: vi.fn(() => () => {}),
        onDynamicIslandVisibilityChange: vi.fn(() => () => {}),
        onTaskbarLyricVisibilityChange: vi.fn(() => () => {}),
        isDesktopLyricOpen: vi.fn(async () => false),
        isDynamicIslandOpen: vi.fn(async () => false),
        isTaskbarLyricOpen: vi.fn(async () => false),
      },
    },
  });
  const pinia = createPinia().use(piniaPersistedstate);
  createApp({}).use(pinia);
  setActivePinia(pinia);
  return pinia;
};

beforeEach(() => {
  setupPinia();
});

afterEach(() => {
  localStorage.clear();
});

describe("内嵌评论开关状态", () => {
  it("切换内嵌评论打开时关闭播放队列，且状态不持久化", async () => {
    const status = useStatusStore();
    status.fullQueueOpen = true;
    await nextTick();
    expect(status.fullCommentsOpen).toBe(false);

    status.toggleFullComments();
    await nextTick();
    expect(status.fullCommentsOpen).toBe(true);
    expect(status.fullQueueOpen).toBe(false);

    status.toggleFullComments();
    expect(status.fullCommentsOpen).toBe(false);
    const persisted = localStorage.getItem("status");
    expect(persisted ? JSON.parse(persisted) : {}).not.toHaveProperty("fullCommentsOpen");
  });

  it("任意入口打开播放队列都会收起内嵌评论", async () => {
    const status = useStatusStore();
    status.fullCommentsOpen = true;
    expect(status.fullCommentsOpen).toBe(true);

    status.fullQueueOpen = true;
    await nextTick();
    expect(status.fullCommentsOpen).toBe(false);
    expect(status.fullQueueOpen).toBe(true);
  });

  it("收起全屏播放器时自动关闭内嵌评论", async () => {
    const status = useStatusStore();
    status.isPlayerExpanded = true;
    status.fullCommentsOpen = true;
    expect(status.fullCommentsOpen).toBe(true);

    status.isPlayerExpanded = false;
    await nextTick();
    expect(status.fullCommentsOpen).toBe(false);
    expect(status.isPlayerExpanded).toBe(false);
  });
});

describe("内嵌评论布局设置", () => {
  it("默认为 cover，修改后在 reset 后回到默认", () => {
    const settings = useSettingsStore();
    expect(settings.player.fullCommentsMode).toBe("cover");

    settings.player.fullCommentsMode = "lyric";
    expect(settings.player.fullCommentsMode).toBe("lyric");
    settings.$reset();
    expect(settings.player.fullCommentsMode).toBe("cover");
  });

  it("localStorage 中非法值在 hydration 后回退为 cover", () => {
    setupPinia({ fullCommentsMode: "invalid-value", layout: "classic" });
    const settings = useSettingsStore();
    expect(settings.player.fullCommentsMode).toBe("cover");
  });

  it("localStorage 中合法的 lyric 值可正常恢复", () => {
    setupPinia({ fullCommentsMode: "lyric", layout: "fullCover" });
    const settings = useSettingsStore();
    expect(settings.player.fullCommentsMode).toBe("lyric");
  });
});
