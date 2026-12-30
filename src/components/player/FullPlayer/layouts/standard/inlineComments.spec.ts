import { mount } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createApp, nextTick, ref } from "vue";
import type { Track } from "@shared/types/player";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStatusStore } from "@/stores/status";
import { useSettingsStore } from "@/stores/settings";
import { useMediaStore } from "@/stores/media";
import { fullPlayerContextKey } from "../../context";
import ClassicLayout from "./ClassicLayout.vue";
import FullCoverLayout from "./FullCoverLayout.vue";
import FullLyricLayout from "./FullLyricLayout.vue";

vi.mock("@/services/lyric/loader", () => ({
  watchLyricPreference: vi.fn(),
}));

vi.mock("@/utils/color", () => ({
  extractColorFromUrl: vi.fn(async () => null),
  hexToRgb: () => "255, 255, 255",
}));

const currentTrack: Track = {
  id: "100",
  title: "测试歌曲",
  artists: [{ id: "a1", name: "歌手" }],
  duration: 180000,
  source: "netease",
};

const wrappers: VueWrapper[] = [];

const makePinia = () => {
  const pinia = createPinia();
  createApp({}).use(pinia);
  setActivePinia(pinia);
  return pinia;
};

const mountLayout = (component: unknown, pinia: ReturnType<typeof makePinia>) => {
  const media = useMediaStore();
  media.track = currentTrack;
  media.parsedLyric = [
    { startTime: 0, endTime: 1000, words: [] },
  ] as unknown as typeof media.parsedLyric;

  const wrapper = mount(component as never, {
    global: {
      plugins: [pinia],
      provide: {
        [fullPlayerContextKey as symbol]: {
          immersive: ref(false),
          playerVisible: ref(true),
          lyricMounted: ref(true),
          contentActive: ref(true),
          onLyricReady: () => {},
          onBarEnter: () => {},
          onBarLeave: () => {},
        },
      },
      stubs: {
        PlayerTopBar: {
          template: "<div class='top-bar'><slot name='left' /></div>",
        },
        PlayerLyric: {
          props: ["visible"],
          template: "<div class='player-lyric' :data-visible='visible' />",
        },
        LyricActions: { template: "<div />" },
        QueuePanel: { template: "<div />" },
        PlayerCover: {
          props: ["visible"],
          template: "<div class='player-cover' :data-visible='visible' />",
        },
        PlayerData: { template: "<div />" },
        PlayerBottomBar: { template: "<div />" },
        FullPlayerComments: { template: "<div class='inline-comments-stub' />" },
        SButton: {
          template: "<button class='lyric-toggle'><slot /></button>",
        },
      },
    },
  });
  wrappers.push(wrapper);
  return wrapper;
};

beforeEach(() => {
  localStorage.clear();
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
});

afterEach(() => {
  while (wrappers.length) wrappers.pop()!.unmount();
  localStorage.clear();
});

describe("全屏布局内嵌评论几何与歌词联动", () => {
  it("ClassicLayout cover 模式显示左封面右评论并冻结歌词，点歌词按钮关闭评论", async () => {
    const pinia = makePinia();
    const settings = useSettingsStore();
    settings.player.fullCommentsMode = "cover";
    const status = useStatusStore();
    status.isPlayerExpanded = true;
    status.showLyric = true;
    status.fullCommentsOpen = true;
    await nextTick();

    const wrapper = mountLayout(ClassicLayout, pinia);
    await nextTick();

    expect(wrapper.find(".inline-comments-stub").exists()).toBe(true);
    expect(wrapper.get(".player-lyric").attributes("data-visible")).toBe("false");
    expect(wrapper.get(".player-cover").attributes("data-visible")).toBe("true");

    await wrapper.findAll("button")[0].trigger("click");
    expect(status.fullCommentsOpen).toBe(false);
    expect(status.showLyric).toBe(true);
  });

  it("ClassicLayout lyric 模式保留右侧歌词并暂停封面，歌词按钮只切歌词开关", async () => {
    const pinia = makePinia();
    const settings = useSettingsStore();
    settings.player.fullCommentsMode = "lyric";
    const status = useStatusStore();
    status.isPlayerExpanded = true;
    status.showLyric = true;
    status.fullCommentsOpen = true;
    await nextTick();

    const wrapper = mountLayout(ClassicLayout, pinia);
    await nextTick();

    expect(wrapper.get(".player-lyric").attributes("data-visible")).toBe("true");
    expect(wrapper.get(".player-cover").attributes("data-visible")).toBe("false");

    await wrapper.findAll("button")[0].trigger("click");
    expect(status.fullCommentsOpen).toBe(true);
    expect(status.showLyric).toBe(false);

    // showLyric 为 false 时歌词列必须 opacity-0，不出现冻结的静止歌词
    await nextTick();
    const lyricCol = wrapper.get(".player-lyric").element.parentElement!;
    expect(lyricCol.className).toContain("opacity-0");
  });

  it("FullCoverLayout lyric 模式隐藏封面与顶底遮罩但保留右侧歌词运行", async () => {
    const pinia = makePinia();
    const settings = useSettingsStore();
    settings.player.fullCommentsMode = "lyric";
    const status = useStatusStore();
    status.isPlayerExpanded = true;
    status.fullCommentsOpen = true;
    await nextTick();

    const wrapper = mountLayout(FullCoverLayout, pinia);
    await nextTick();

    expect(wrapper.get(".player-cover").attributes("data-visible")).toBe("false");
    expect(wrapper.get(".player-lyric").attributes("data-visible")).toBe("true");
    expect(wrapper.get("[data-player-layout='mask-bottom']").classes()).toContain("opacity-0");
    expect(wrapper.find(".inline-comments-stub").exists()).toBe(true);
  });

  it("FullLyricLayout cover 模式替换歌词，lyric 模式左歌词右评论并排", async () => {
    const pinia = makePinia();
    const settings = useSettingsStore();
    settings.player.fullCommentsMode = "cover";
    const status = useStatusStore();
    status.isPlayerExpanded = true;
    status.fullCommentsOpen = true;
    await nextTick();

    const wrapper = mountLayout(FullLyricLayout, pinia);
    await nextTick();
    expect(wrapper.get(".player-lyric").attributes("data-visible")).toBe("false");

    settings.player.fullCommentsMode = "lyric";
    await nextTick();
    expect(wrapper.get(".player-lyric").attributes("data-visible")).toBe("true");
    expect(wrapper.find(".inline-comments-stub").exists()).toBe(true);
  });
});
