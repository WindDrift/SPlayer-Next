import { mount } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createI18n } from "vue-i18n";
import { createApp, nextTick, ref } from "vue";
import type { Track } from "@shared/types/player";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import FullPlayerComments from "./FullPlayerComments.vue";

vi.mock("@/utils/voicePlayer", async () => {
  const { ref: createRef, readonly } = await import("vue");
  return {
    activeVoiceId: readonly(createRef<string | null>(null)),
    activeVoiceOwner: readonly(createRef("default")),
    voicePlaying: readonly(createRef(false)),
    voiceCurrentTime: readonly(createRef(0)),
    voiceDuration: readonly(createRef(0)),
    stopVoice: vi.fn(),
    toggleVoice: vi.fn(),
    seekVoice: vi.fn(),
  };
});

vi.mock("@/services/lyric/loader", () => ({
  watchLyricPreference: vi.fn(),
}));

vi.mock("@/services/lyric/loader", () => ({
  watchLyricPreference: vi.fn(),
}));

/** 等待异步请求与响应式刷新完成 */
const flushAll = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

/**
 * 构造测试曲目
 * @param id - 曲目 ID
 * @param source - 平台标识
 * @returns 测试曲目
 */
const track = (id: string, source: Track["source"] = "netease"): Track => ({
  id,
  title: `歌曲 ${id}`,
  cover: `https://example.com/${id}.jpg`,
  artists: [{ id: "a", name: "歌手甲" }],
  duration: 180000,
  source,
});

const contextValue = {
  immersive: ref(false),
  playerVisible: ref(true),
  lyricMounted: ref(true),
  contentActive: ref(true),
  onLyricReady: vi.fn(),
  onBarEnter: vi.fn(),
  onBarLeave: vi.fn(),
};

vi.mock("./context", () => ({
  useFullPlayer: () => contextValue,
}));

const wrappers: VueWrapper[] = [];

/**
 * 初始化测试 store 与当前播放曲目
 * @param currentTrack - 初始播放曲目
 * @returns Pinia 实例与媒体 store
 */
const seedStores = (currentTrack: Track) => {
  const pinia = createPinia();
  createApp({}).use(pinia);
  setActivePinia(pinia);
  const media = useMediaStore();
  media.track = currentTrack;
  media.parsedLyric = [
    { startTime: 0, endTime: 1000, words: [] },
  ] as unknown as typeof media.parsedLyric;
  return { pinia, media };
};

/** 挂载内嵌评论面板 */
const mountPanel = (pinia: ReturnType<typeof createPinia>) => {
  const wrapper = mount(FullPlayerComments, {
    global: {
      plugins: [
        pinia,
        createI18n({ legacy: false, locale: "zh-CN", missingWarn: false, fallbackWarn: false }),
      ],
      stubs: {
        SImg: { template: "<div />" },
        SLoading: { template: "<div />" },
        SButton: {
          props: ["disabled"],
          emits: ["click"],
          template:
            "<button :disabled='disabled' @click='$emit(\"click\", $event)'><slot name='icon' /><slot /></button>",
        },
        SPopselect: {
          props: ["modelValue", "options"],
          template: "<div class='popselect' :data-value='modelValue'><slot name='trigger' /></div>",
        },
        CommentItem: {
          props: ["item"],
          template: "<div class='comment-item'>{{ item.text }}</div>",
        },
        SVirtualList: {
          props: ["items"],
          emits: ["reachBottom"],
          setup(_props, { expose }) {
            const scrollRef = ref<HTMLElement | null>(null);
            expose({ scrollRef, scrollTo: vi.fn() });
            return { scrollRef };
          },
          template:
            "<div class='v-list' ref='scrollRef'><slot v-for='item in items' :key='item.id' :item='item' /><slot name='footer' /></div>",
        },
      },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};

beforeEach(() => {
  localStorage.clear();
  contextValue.onBarEnter.mockReset();
  contextValue.onBarLeave.mockReset();
  Object.assign(window, {
    api: {
      comments: {
        sources: vi.fn().mockResolvedValue([
          {
            id: "builtin:netease",
            name: "NCM",
            kind: "builtin",
            platform: "netease",
            sorts: ["recommended", "hot"],
          },
          {
            id: "builtin:qqmusic",
            name: "QM",
            kind: "builtin",
            platform: "qqmusic",
            sorts: ["hot", "new"],
          },
        ]),
        get: vi.fn().mockImplementation(async (args: { page: number }) => ({
          ok: true,
          data: {
            list: [{ id: `c-${args.page}`, userName: "用户", text: `评论 ${args.page}` }],
            total: 40,
            page: args.page,
            limit: 20,
            hasMore: true,
            nextCursor: `cursor-${args.page}`,
          },
        })),
        replies: vi.fn(),
      },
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
});

afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount();
  localStorage.clear();
});

describe("FullPlayerComments 内嵌评论面板", () => {
  it("显示当前曲目与平台匹配源，切歌保留来源，关闭按钮触发 close", async () => {
    const { pinia, media } = seedStores(track("1", "netease"));
    useStatusStore().fullCommentsOpen = true;
    const wrapper = mountPanel(pinia);
    await flushAll();

    expect(wrapper.text()).toContain("歌曲 1");
    expect(wrapper.text()).toContain("歌手甲");
    expect(window.api.comments.get).toHaveBeenCalledTimes(1);
    expect(window.api.comments.get).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceId: "builtin:netease", page: 1 }),
    );

    media.track = track("2", "qqmusic");
    await flushAll();
    expect(wrapper.text()).toContain("歌曲 2");
    expect(window.api.comments.get).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceId: "builtin:netease", page: 1 }),
    );

    await wrapper.get("[data-action='close-comments']").trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("关闭后卸载列表，重开重置来源并匹配新曲目平台", async () => {
    const { pinia, media } = seedStores(track("1", "netease"));
    const status = useStatusStore();
    status.fullCommentsOpen = true;
    const wrapper = mountPanel(pinia);
    await flushAll();
    expect(window.api.comments.get).toHaveBeenCalledTimes(1);

    status.fullCommentsOpen = false;
    await flushAll();
    expect(wrapper.find(".v-list").exists()).toBe(false);

    media.track = track("3", "qqmusic");
    await flushAll();
    expect(window.api.comments.get).toHaveBeenCalledTimes(1);

    status.fullCommentsOpen = true;
    await flushAll();
    expect(window.api.comments.get).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceId: "builtin:qqmusic", page: 1 }),
    );
    expect(wrapper.text()).toContain("歌曲 3");
  });

  it("鼠标进入与离开时同步顶底栏悬停状态，卸载时释放悬停锁定", async () => {
    const { pinia } = seedStores(track("1"));
    useStatusStore().fullCommentsOpen = true;
    const wrapper = mountPanel(pinia);
    await flushAll();

    await wrapper.get("[data-player-inline-comments]").trigger("mouseenter");
    expect(contextValue.onBarEnter).toHaveBeenCalled();

    await wrapper.get("[data-player-inline-comments]").trigger("mouseleave");
    expect(contextValue.onBarLeave).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    expect(contextValue.onBarLeave).toHaveBeenCalledTimes(2);
  });

  it("首页内容不足一屏时自动续载下一页", async () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(300);
    const { pinia } = seedStores(track("1"));
    useStatusStore().fullCommentsOpen = true;
    mountPanel(pinia);
    await flushAll();
    expect(window.api.comments.get).toHaveBeenCalledTimes(6);
  });

  it("默认无布局尺寸（clientHeight 为 0）时不自动续载", async () => {
    const { pinia } = seedStores(track("1"));
    useStatusStore().fullCommentsOpen = true;
    mountPanel(pinia);
    await flushAll();
    expect(window.api.comments.get).toHaveBeenCalledTimes(1);
  });
});
