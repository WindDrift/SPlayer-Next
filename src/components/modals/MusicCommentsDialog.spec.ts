import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { createI18n } from "vue-i18n";
import { nextTick } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";
import MusicCommentsDialog from "./MusicCommentsDialog.vue";

vi.mock("@/utils/voicePlayer", async () => {
  const { ref, readonly } = await import("vue");
  return {
    activeVoiceId: readonly(ref<string | null>(null)),
    activeVoiceOwner: readonly(ref("default")),
    voicePlaying: readonly(ref(false)),
    voiceCurrentTime: readonly(ref(0)),
    voiceDuration: readonly(ref(0)),
    stopVoice: vi.fn(),
    toggleVoice: vi.fn(),
    seekVoice: vi.fn(),
  };
});

const flushAll = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

describe("MusicCommentsDialog 共享内核回归", () => {
  beforeEach(() => {
    Object.assign(window, {
      api: {
        comments: {
          sources: vi.fn().mockResolvedValue([
            {
              id: "builtin:netease",
              name: "NCM",
              kind: "builtin",
              platform: "netease",
              sorts: ["recommended", "hot", "new"],
            },
          ]),
          get: vi.fn().mockResolvedValue({
            ok: true,
            data: {
              list: [
                {
                  id: "c1",
                  userName: "测试用户",
                  text: "这是一条测试评论",
                  isCreator: true,
                  badges: ["主创说"],
                },
              ],
              total: 1,
              page: 1,
              limit: 20,
              hasMore: false,
            },
          }),
          replies: vi.fn(),
        },
      },
    });
  });

  it("打开指定曲目弹窗拉取评论并渲染共享评论行，关闭后清空", async () => {
    const track: Track = {
      id: "100",
      title: "测试歌曲",
      artists: [{ id: "a1", name: "歌手" }],
      duration: 120000,
      source: "netease",
    };
    const pinia = createPinia();
    const i18n = createI18n({
      legacy: false,
      locale: "zh-CN",
      missingWarn: false,
      fallbackWarn: false,
    });
    const wrapper = mount(MusicCommentsDialog, {
      global: {
        plugins: [pinia, i18n],
        stubs: {
          SDialog: {
            props: ["open"],
            template: '<div v-if="open"><slot /></div>',
          },
          STabs: { template: "<div />" },
          SPopselect: { template: "<div><slot name='trigger' /></div>" },
          SButton: { template: "<button><slot name='icon' /><slot /></button>" },
          SLoading: { template: "<div />" },
          STag: { template: "<span><slot /></span>" },
          SImg: { template: "<div />" },
          SSlider: { template: "<div />" },
          SVirtualList: {
            props: ["items"],
            setup: (_props, { expose }) => {
              expose({ scrollTo: vi.fn() });
            },
            template:
              "<div><div v-for='item in items' :key='item.id'><slot :item='item' /></div></div>",
          },
          IconLucideArrowUpDown: true,
          IconLucideRefreshCw: true,
          IconLucideMessageCircleOff: true,
          IconLucideThumbsUp: true,
          IconLucidePause: true,
          IconLucidePlay: true,
          IconLucideHeadphones: true,
          IconLucideChevronDown: true,
          IconLucideChevronUp: true,
        },
      },
    });

    expect(wrapper.text()).not.toContain("这是一条测试评论");

    const { useStatusStore } = await import("@/stores/status");
    const status = useStatusStore(pinia);
    status.showComments(track);
    await flushAll();

    expect(wrapper.text()).toContain("这是一条测试评论");
    expect(wrapper.text()).toContain("测试用户");
    expect(wrapper.text()).toContain("主创说");

    status.commentsOpen = false;
    await flushAll();
    expect(window.api.comments.get).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });
});
