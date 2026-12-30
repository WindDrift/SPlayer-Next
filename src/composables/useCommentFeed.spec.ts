import { effectScope, nextTick, ref } from "vue";
import type { EffectScope, Ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "@shared/types/player";
import type { CommentSource, MusicCommentItem, MusicCommentQuery } from "@shared/types/comment";
import { useCommentFeed } from "./useCommentFeed";

const mocks = vi.hoisted(() => ({
  sources: vi.fn(),
  get: vi.fn(),
  replies: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));

vi.mock("@/composables/useToast", () => ({
  toast: { error: mocks.toastError },
}));

vi.mock("@/utils/voicePlayer", async () => {
  const { ref: createRef, readonly } = await import("vue");
  const activeVoiceId = createRef<string | null>(null);
  const activeVoiceOwner = createRef<string>("default");
  const voicePlaying = createRef(false);
  const voiceCurrentTime = createRef(0);
  const voiceDuration = createRef(0);
  const stopVoice = vi.fn(() => {
    activeVoiceId.value = null;
    activeVoiceOwner.value = "default";
    voicePlaying.value = false;
  });
  const toggleVoice = vi.fn((id: string, _url: string, options?: { owner?: string }) => {
    activeVoiceId.value = id;
    activeVoiceOwner.value = options?.owner ?? "default";
    voicePlaying.value = true;
  });
  const seekVoice = vi.fn();
  return {
    activeVoiceId: readonly(activeVoiceId),
    activeVoiceOwner: readonly(activeVoiceOwner),
    voicePlaying: readonly(voicePlaying),
    voiceCurrentTime: readonly(voiceCurrentTime),
    voiceDuration: readonly(voiceDuration),
    stopVoice,
    toggleVoice,
    seekVoice,
  };
});

const SOURCES: CommentSource[] = [
  {
    id: "builtin:netease",
    name: "NCM",
    kind: "builtin",
    platform: "netease",
    sorts: ["recommended", "hot", "new"],
  },
  {
    id: "builtin:qqmusic",
    name: "QM",
    kind: "builtin",
    platform: "qqmusic",
    sorts: ["hot", "new"],
  },
  {
    id: "builtin:kugou",
    name: "KG",
    kind: "builtin",
    platform: "kugou",
    sorts: ["hot"],
  },
];

/**
 * 构造测试曲目
 * @param id - 曲目 ID
 * @param source - 平台来源
 * @returns 测试曲目
 */
const makeTrack = (id: string, source: Track["source"] = "netease"): Track => ({
  id,
  title: `Song ${id}`,
  artists: [{ id: "a1", name: "Artist" }],
  duration: 180000,
  source,
});

/**
 * 构造单条评论
 * @param id - 评论 ID
 * @param extra - 附加字段
 * @returns 测试评论
 */
const makeComment = (id: string, extra: Partial<MusicCommentItem> = {}): MusicCommentItem => ({
  id,
  userName: `User ${id}`,
  text: `Text ${id}`,
  ...extra,
});

/**
 * 构造成功分页响应
 * @param list - 评论列表
 * @param extra - 分页附加字段
 * @returns IPC 成功响应
 */
const okPage = (
  list: MusicCommentItem[],
  extra: Partial<{ total: number; page: number; hasMore: boolean; nextCursor: string }> = {},
) => ({
  ok: true as const,
  data: {
    list,
    total: extra.total ?? list.length,
    page: extra.page ?? 1,
    limit: 20,
    hasMore: extra.hasMore,
    nextCursor: extra.nextCursor,
  },
});

/** 等待异步链路与 Vue watch 刷新完成 */
const flushAll = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

const scopes: EffectScope[] = [];

/**
 * 在独立 effectScope 中创建评论内核
 * @param track - 曲目引用
 * @param active - 活跃状态引用
 * @param voiceOwner - 语音归属标识
 * @param preserveSourceOnTrackChange - 切歌是否保留来源
 * @returns 评论内核与滚动回调
 */
const createFeed = (
  track: Ref<Track | null>,
  active: Ref<boolean>,
  voiceOwner = "inline",
  preserveSourceOnTrackChange = true,
) => {
  const scrollListToTop = vi.fn();
  const scope = effectScope();
  scopes.push(scope);
  const feed = scope.run(() =>
    useCommentFeed({
      track,
      active,
      voiceOwner,
      preserveSourceOnTrackChange,
      scrollListToTop,
    }),
  )!;
  return { feed, scrollListToTop };
};

beforeEach(() => {
  Object.assign(window, {
    api: {
      comments: {
        sources: mocks.sources,
        get: mocks.get,
        replies: mocks.replies,
      },
    },
  });
  mocks.sources.mockReset().mockResolvedValue(SOURCES);
  mocks.get.mockReset().mockImplementation(async (args: MusicCommentQuery) =>
    okPage([makeComment(`${args.sourceId}-${args.page}`)], {
      total: 40,
      page: args.page,
      hasMore: args.page < 2,
      nextCursor: `cursor-${args.page}`,
    }),
  );
  mocks.replies.mockReset().mockResolvedValue({
    ok: true,
    data: { list: [], total: 0, hasMore: false },
  });
});

afterEach(() => {
  while (scopes.length) scopes.pop()!.stop();
});

describe("useCommentFeed", () => {
  it("打开会话优先匹配曲目平台源，每次打开只请求一次第一页", async () => {
    const track = ref<Track | null>(makeTrack("1", "qqmusic"));
    const active = ref(false);
    const { feed, scrollListToTop } = createFeed(track, active);

    active.value = true;
    await flushAll();

    expect(mocks.sources).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(feed.sourceId.value).toBe("builtin:qqmusic");
    expect(mocks.get.mock.calls[0][0]).toMatchObject({
      sourceId: "builtin:qqmusic",
      sort: "hot",
      page: 1,
    });
    expect(scrollListToTop).toHaveBeenCalledWith(0);

    active.value = false;
    await flushAll();
    expect(feed.items.value).toEqual([]);

    active.value = true;
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });

  it("本地曲目无对应内置平台时回退第一个可用评论源", async () => {
    const track = ref<Track | null>(makeTrack("local-1", "local"));
    const active = ref(true);
    createFeed(track, active);
    await flushAll();
    expect(mocks.get.mock.calls[0][0].sourceId).toBe("builtin:netease");
  });

  it("手动切源与切排序各自只触发一次加载，并按源记忆排序", async () => {
    const track = ref<Track | null>(makeTrack("1", "netease"));
    const active = ref(true);
    const { feed } = createFeed(track, active);
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(mocks.get.mock.calls[0][0].sort).toBe("recommended");

    feed.selectSort("new");
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.get.mock.calls[1][0].sort).toBe("new");

    feed.selectSource("builtin:qqmusic");
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(3);
    expect(mocks.get.mock.calls[2][0]).toMatchObject({
      sourceId: "builtin:qqmusic",
      sort: "hot",
    });

    feed.selectSource("builtin:netease");
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(4);
    expect(mocks.get.mock.calls[3][0]).toMatchObject({
      sourceId: "builtin:netease",
      sort: "new",
    });
  });

  it("内嵌模式切歌保留来源与排序，切歌请求不受迟到旧响应污染", async () => {
    const deferreds: Array<{
      args: MusicCommentQuery;
      resolve: (value: unknown) => void;
    }> = [];
    mocks.get.mockImplementation(
      (args: MusicCommentQuery) =>
        new Promise((resolve) => {
          deferreds.push({ args, resolve });
        }),
    );

    const track = ref<Track | null>(makeTrack("1", "netease"));
    const active = ref(true);
    const { feed } = createFeed(track, active);
    await flushAll();
    expect(deferreds).toHaveLength(1);
    const stale = deferreds[0];

    track.value = makeTrack("2", "qqmusic");
    await flushAll();
    expect(deferreds).toHaveLength(2);
    expect(feed.sourceId.value).toBe("builtin:netease");
    expect(deferreds[1].args).toMatchObject({ sourceId: "builtin:netease", page: 1 });

    deferreds[1].resolve(okPage([makeComment("new-track-comment")]));
    await flushAll();
    stale.resolve(okPage([makeComment("stale-comment")]));
    await flushAll();

    expect(feed.items.value.map((item) => item.id)).toEqual(["new-track-comment"]);
  });

  it("追加下一页按 ID 去重，加载更多失败时阻止自动重试并支持手动重试", async () => {
    mocks.get.mockReset().mockImplementationOnce(async () =>
      okPage([makeComment("a"), makeComment("b")], {
        total: 5,
        hasMore: true,
        nextCursor: "c1",
      }),
    );
    const track = ref<Track | null>(makeTrack("1"));
    const active = ref(true);
    const { feed } = createFeed(track, active);
    await flushAll();

    mocks.get.mockResolvedValueOnce(
      okPage([makeComment("b"), makeComment("c")], {
        total: 5,
        page: 2,
        hasMore: true,
        nextCursor: "c2",
      }),
    );
    feed.loadMore();
    await flushAll();
    expect(feed.items.value.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(mocks.get.mock.calls[1][0].cursor).toBe("c1");

    mocks.get.mockResolvedValueOnce({ ok: false, error: "network down" });
    feed.loadMore();
    await flushAll();
    expect(feed.loadMoreError.value).toBe("network down");

    feed.loadMore();
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(3);

    mocks.get.mockResolvedValueOnce(
      okPage([makeComment("d")], { total: 5, page: 2, hasMore: false }),
    );
    feed.retryLoadMore();
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(4);
    expect(feed.items.value.map((item) => item.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("NCM 楼中楼展开、分页加载更多、去重与收起", async () => {
    const track = ref<Track | null>(makeTrack("1", "netease"));
    const active = ref(true);
    const { feed } = createFeed(track, active);
    await flushAll();

    const parent = makeComment("p1", {
      threadId: "R_SO_4_999",
      replyTotal: 12,
      hasMoreReply: true,
    });
    expect(feed.canExpandReplies(parent)).toBe(true);

    mocks.replies.mockResolvedValueOnce({
      ok: true,
      data: {
        list: [makeComment("r1"), makeComment("r2")],
        total: 12,
        hasMore: true,
        nextCursor: "time-2",
      },
    });
    feed.handleExpandReplies(parent);
    await flushAll();
    expect(feed.floorReplies.p1.expanded).toBe(true);
    expect(feed.floorReplies.p1.list.map((entry) => entry.id)).toEqual(["r1", "r2"]);
    expect(mocks.replies.mock.calls[0][0]).toMatchObject({
      commentId: "p1",
      threadId: "R_SO_4_999",
      limit: 5,
    });

    mocks.replies.mockResolvedValueOnce({
      ok: true,
      data: {
        list: [makeComment("r2"), makeComment("r3")],
        total: 12,
        hasMore: false,
      },
    });
    await feed.fetchReplies(parent, true);
    expect(feed.floorReplies.p1.list.map((entry) => entry.id)).toEqual(["r1", "r2", "r3"]);
    expect(mocks.replies.mock.calls[1][0].cursor).toBe("time-2");

    feed.collapseReplies(parent);
    expect(feed.floorReplies.p1.expanded).toBe(false);
    feed.handleExpandReplies(parent);
    expect(feed.floorReplies.p1.expanded).toBe(true);
    expect(mocks.replies).toHaveBeenCalledTimes(2);

    feed.selectSource("builtin:qqmusic");
    expect(feed.canExpandReplies(parent)).toBe(false);
  });

  it("按 voiceOwner 隔离弹窗与内嵌的语音状态与停止行为", async () => {
    const voiceMod = await import("@/utils/voicePlayer");
    const track = ref<Track | null>(makeTrack("1"));
    const dialogActive = ref(true);
    const inlineActive = ref(true);
    const { feed: dialogFeed } = createFeed(track, dialogActive, "dialog", false);
    const { feed: inlineFeed } = createFeed(track, inlineActive, "inline", true);
    await flushAll();

    const sharedItem = makeComment("shared-voice", {
      voice: { url: "https://example.com/a.mp3" },
    });
    dialogFeed.handleToggleVoice(sharedItem);
    expect(voiceMod.toggleVoice).toHaveBeenCalledWith(
      "shared-voice",
      "https://example.com/a.mp3",
      expect.objectContaining({ owner: "dialog" }),
    );
    expect(dialogFeed.isVoiceActive(sharedItem)).toBe(true);
    expect(inlineFeed.isVoiceActive(sharedItem)).toBe(false);

    inlineActive.value = false;
    await flushAll();
    expect(voiceMod.stopVoice).not.toHaveBeenCalled();
    expect(voiceMod.activeVoiceId.value).toBe("shared-voice");

    inlineActive.value = true;
    await flushAll();
    inlineFeed.handleToggleVoice(sharedItem);
    expect(inlineFeed.isVoiceActive(sharedItem)).toBe(true);
    expect(dialogFeed.isVoiceActive(sharedItem)).toBe(false);

    dialogActive.value = false;
    await flushAll();
    expect(voiceMod.stopVoice).not.toHaveBeenCalled();
    expect(voiceMod.activeVoiceId.value).toBe("shared-voice");

    inlineActive.value = false;
    await flushAll();
    expect(voiceMod.stopVoice).toHaveBeenCalledTimes(1);
    expect(voiceMod.activeVoiceId.value).toBeNull();
  });

  it("弹窗模式关闭清空来源排序记忆，切歌不自动重拉", async () => {
    const track = ref<Track | null>(makeTrack("1", "netease"));
    const active = ref(true);
    const { feed } = createFeed(track, active, "dialog", false);
    await flushAll();

    feed.selectSort("hot");
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(2);

    track.value = makeTrack("2", "netease");
    await flushAll();
    expect(mocks.get).toHaveBeenCalledTimes(2);

    active.value = false;
    await flushAll();
    track.value = makeTrack("3", "qqmusic");
    active.value = true;
    await flushAll();
    expect(feed.sourceId.value).toBe("builtin:qqmusic");
    expect(feed.currentSort.value).toBe("hot");
  });

  it("后端持续返回 hasMore 但去重后无新条目时自动停止分页", async () => {
    mocks.get.mockReset();
    mocks.get
      .mockResolvedValueOnce(
        okPage([makeComment("a"), makeComment("b")], {
          total: 100,
          page: 1,
          hasMore: true,
          nextCursor: "c1",
        }),
      )
      .mockImplementation(async (args: MusicCommentQuery) =>
        okPage([makeComment("a"), makeComment("b")], {
          total: 100,
          page: args.page,
          hasMore: true,
          nextCursor: `c${args.page + 1}`,
        }),
      );

    const track = ref<Track | null>(makeTrack("1"));
    const active = ref(true);
    const { feed } = createFeed(track, active);
    await flushAll();

    for (let i = 0; i < 5; i++) {
      feed.loadMore();
      await flushAll();
    }

    expect(mocks.get).toHaveBeenCalledTimes(3);
    expect(feed.hasMore.value).toBe(false);
    expect(feed.items.value.map((item) => item.id)).toEqual(["a", "b"]);
  });
});
