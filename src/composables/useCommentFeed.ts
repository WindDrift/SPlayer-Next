import type { Ref } from "vue";
import { onScopeDispose, reactive, ref, shallowRef, toRaw, watch } from "vue";
import type { CommentSort, CommentSource, MusicCommentItem } from "@shared/types/comment";
import type { Track } from "@shared/types/player";
import type { Platform } from "@shared/types/platform";
import { toast } from "@/composables/useToast";
import {
  activeVoiceId,
  activeVoiceOwner,
  seekVoice,
  stopVoice,
  toggleVoice,
  voiceCurrentTime,
  voiceDuration,
  voicePlaying,
} from "@/utils/voicePlayer";

/** 单条评论的楼中楼展开状态 */
export interface CommentFloorReplyState {
  list: MusicCommentItem[];
  hasMore: boolean;
  nextCursor?: string;
  loadingInitial: boolean;
  loadingMore: boolean;
  expanded: boolean;
}

/** 评论数据内核参数 */
export interface UseCommentFeedOptions {
  /** 目标曲目 */
  track: Ref<Track | null>;
  /** 当前容器是否活跃 */
  active: Ref<boolean>;
  /** 语音播放归属标识，用于隔离多容器的语音生命周期 */
  voiceOwner: string;
  /** 内嵌模式开启期间切歌时保留当前来源与排序 */
  preserveSourceOnTrackChange?: boolean;
  /** 将评论列表滚动到指定像素位置 */
  scrollListToTop?: (top: number, behavior?: ScrollBehavior) => void;
}

const PAGE_LIMIT = 20;
const REPLY_LIMIT = 5;

/**
 * 构造曲目与评论源组成的上下文键
 * @param track - 目标曲目
 * @param sourceId - 评论来源标识
 * @returns 上下文唯一键
 */
const makeContextKey = (track: Track, sourceId: string): string =>
  `${track.source}\n${track.serverId ?? ""}\n${track.id}\n${track.extId ?? ""}\n${sourceId}`;

/**
 * 构造曲目身份键
 * @param track - 目标曲目
 * @returns 曲目身份键
 */
const makeTrackKey = (track: Track | null): string =>
  track ? `${track.source}\n${track.serverId ?? ""}\n${track.id}\n${track.extId ?? ""}` : "";

/**
 * 无头歌曲评论数据层，由容器传入 track 与 active 驱动加载与竞态丢弃
 * @param options - 曲目、活跃状态、语音归属与滚动控制参数
 * @returns 评论源、排序、分页、楼中楼与语音交互的状态和方法
 */
export const useCommentFeed = (options: UseCommentFeedOptions) => {
  const { t } = useI18n();

  const sources = shallowRef<CommentSource[]>([]);
  const sourceId = ref("");
  const sortBySource = reactive(new Map<string, CommentSort>());
  const items = shallowRef<MusicCommentItem[]>([]);
  const currentPage = ref(0);
  const nextCursor = ref<string | undefined>(undefined);
  const hasMore = ref(false);
  const loading = ref(false);
  const loadingMore = ref(false);
  const error = ref("");
  const loadMoreError = ref("");
  const floorReplies = reactive<Record<string, CommentFloorReplyState>>({});
  const expandedTranscripts = reactive(new Set<string>());
  const draggingVoice = ref<{ id: string; timeMs: number } | null>(null);

  let requestToken = 0;
  let sessionToken = 0;
  let sourceChangeSeq = 0;
  let sessionTrackKey = "";
  let noProgressPages = 0;
  let disposed = false;

  const sourceTabs = computed(() =>
    sources.value.map((source) => ({ key: source.id, label: source.name })),
  );
  const sourceOptions = computed(() =>
    sources.value.map((source) => ({ value: source.id, label: source.name })),
  );
  const selectedSource = computed(() =>
    sources.value.find((source) => source.id === sourceId.value),
  );
  const sourcePlatform = computed<Platform | undefined>(() => selectedSource.value?.platform);
  const currentSort = computed(
    () => sortBySource.get(sourceId.value) ?? selectedSource.value?.sorts[0],
  );
  const sortOptions = computed(() =>
    (selectedSource.value?.sorts ?? []).map((key) => ({
      value: key,
      label: t(`comments.sort.${key}`),
    })),
  );

  /** 停止归属当前容器的语音播放 */
  const stopOwnedVoice = (): void => {
    if (activeVoiceOwner.value === options.voiceOwner) stopVoice(true);
  };

  /** 清空评论列表、楼中楼缓存并作废进行中的请求 */
  const resetList = (stopVoicePlayback = true): void => {
    if (stopVoicePlayback) stopOwnedVoice();
    draggingVoice.value = null;
    expandedTranscripts.clear();
    for (const key of Object.keys(floorReplies)) delete floorReplies[key];
    requestToken += 1;
    items.value = [];
    currentPage.value = 0;
    nextCursor.value = undefined;
    hasMore.value = false;
    loading.value = false;
    loadingMore.value = false;
    error.value = "";
    loadMoreError.value = "";
    noProgressPages = 0;
  };

  /** 滚动回评论列表顶部 */
  const scrollToTop = async (): Promise<void> => {
    await nextTick();
    options.scrollListToTop?.(0);
  };

  /**
   * 判断异步响应是否仍对应当前活跃会话、曲目与评论源
   * @param token - 请求代次
   * @param contextKey - 请求发起时的上下文键
   * @returns 响应是否可写入状态
   */
  const isContextCurrent = (token: number, contextKey: string): boolean => {
    const currentTrack = options.track.value;
    return (
      !disposed &&
      options.active.value &&
      token === requestToken &&
      !!currentTrack &&
      makeContextKey(currentTrack, sourceId.value) === contextKey
    );
  };

  /**
   * 拉取可用评论来源列表
   * @returns 是否成功获取到来源列表
   */
  const loadSources = async (): Promise<boolean> => {
    const currentSession = sessionToken;
    try {
      const list = await window.api.comments.sources();
      if (disposed || currentSession !== sessionToken) return false;
      sources.value = list;
      return true;
    } catch (err) {
      if (disposed || currentSession !== sessionToken) return false;
      sources.value = [];
      sourceId.value = "";
      const message = err instanceof Error ? err.message : String(err);
      error.value = message;
      toast.error(message);
      return false;
    }
  };

  /**
   * 解析当前应使用的评论源：优先匹配曲目所属平台，其次保留已选源，再回退首个来源
   */
  const resolveInitialSourceId = (): string => {
    const track = options.track.value;
    const preferred = sources.value.find((source) => source.platform === track?.source);
    return (
      preferred?.id ||
      (sources.value.some((source) => source.id === sourceId.value) ? sourceId.value : "") ||
      sources.value[0]?.id ||
      ""
    );
  };

  /**
   * 加载指定页评论，首页替换列表，后续页按 ID 去重追加
   * @param pageNo - 请求页码，从 1 开始
   */
  const fetchPage = async (pageNo: number): Promise<void> => {
    const track = options.track.value;
    if (!options.active.value || !track || !sourceId.value || !currentSort.value) return;
    const isFirst = pageNo === 1;
    if (!isFirst && (loading.value || loadingMore.value || !hasMore.value || loadMoreError.value)) {
      return;
    }

    const token = isFirst ? ++requestToken : requestToken;
    const contextKey = makeContextKey(track, sourceId.value);
    if (isFirst) {
      loading.value = true;
      error.value = "";
    } else {
      loadingMore.value = true;
      loadMoreError.value = "";
    }

    try {
      const result = await window.api.comments.get({
        sort: currentSort.value,
        sourceId: sourceId.value,
        track: toRaw(track),
        page: pageNo,
        limit: PAGE_LIMIT,
        cursor: isFirst ? undefined : nextCursor.value,
      });
      if (!result.ok) throw new Error(result.error);
      if (!isContextCurrent(token, contextKey)) return;

      const data = result.data;
      let appendedCount = data.list.length;
      if (isFirst) {
        items.value = data.list;
      } else {
        const seen = new Set(items.value.map((entry) => entry.id));
        const appended = data.list.filter((entry) => !seen.has(entry.id));
        appendedCount = appended.length;
        if (appended.length) items.value = [...items.value, ...appended];
      }
      currentPage.value = pageNo;
      nextCursor.value = data.nextCursor;
      noProgressPages = appendedCount === 0 ? noProgressPages + 1 : 0;
      hasMore.value =
        noProgressPages < 2 &&
        (typeof data.hasMore === "boolean"
          ? data.hasMore
          : data.list.length >= PAGE_LIMIT && items.value.length < data.total);
    } catch (err) {
      if (!isContextCurrent(token, contextKey)) return;
      const message = err instanceof Error ? err.message : String(err);
      if (isFirst) {
        error.value = message;
        toast.error(message);
      } else {
        loadMoreError.value = message;
      }
    } finally {
      if (token === requestToken) {
        loading.value = false;
        loadingMore.value = false;
      }
    }
  };

  /**
   * 重新加载第一页评论并滚动回顶部
   */
  const refresh = async (): Promise<void> => {
    if (!options.active.value) return;
    resetList(true);
    await fetchPage(1);
    await scrollToTop();
  };

  /** 打开评论会话：重置全部状态并按当前曲目匹配默认来源后拉取第一页 */
  const openSession = async (): Promise<void> => {
    const currentSession = ++sessionToken;
    const currentSourceSeq = sourceChangeSeq;
    sessionTrackKey = makeTrackKey(options.track.value);
    sortBySource.clear();
    resetList(true);
    if (!options.active.value) return;
    const ok = await loadSources();
    if (!ok || disposed || currentSession !== sessionToken || !options.active.value) return;
    if (sourceChangeSeq === currentSourceSeq) sourceId.value = resolveInitialSourceId();
    await refresh();
  };

  /**
   * 手动切换评论来源并从首页加载
   * @param nextSourceId - 目标评论源标识
   */
  const selectSource = (nextSourceId: string): void => {
    if (!nextSourceId || nextSourceId === sourceId.value) return;
    sourceChangeSeq += 1;
    sourceId.value = nextSourceId;
    void refresh();
  };

  /**
   * 切换当前来源的排序方式，从首页重新获取评论
   * @param key - 菜单选中的排序键
   */
  const selectSort = (key: string | number | boolean): void => {
    const sort = selectedSource.value?.sorts.find((value) => value === key);
    if (!sort || sort === currentSort.value) return;
    sortBySource.set(sourceId.value, sort);
    void refresh();
  };

  /** 虚拟列表触底时追加下一页评论 */
  const loadMore = (): void => {
    if (
      !options.active.value ||
      loading.value ||
      loadingMore.value ||
      !hasMore.value ||
      loadMoreError.value
    ) {
      return;
    }
    void fetchPage(currentPage.value + 1);
  };

  /** 重试加载失败的下一页评论 */
  const retryLoadMore = (): void => {
    loadMoreError.value = "";
    void fetchPage(currentPage.value + 1);
  };

  /** 判断评论是否支持展开 NCM 楼中楼回复 */
  const canExpandReplies = (item: MusicCommentItem): boolean =>
    sourcePlatform.value === "netease" && Boolean(item.hasMoreReply && item.replyTotal);

  /**
   * 加载某条评论的楼中楼回复
   * @param item - 父评论
   * @param loadMore - 是否追加下一页
   */
  const fetchReplies = async (item: MusicCommentItem, loadMore: boolean): Promise<void> => {
    const track = options.track.value;
    if (!options.active.value || !track || !sourceId.value) return;

    const state = (floorReplies[item.id] ??= reactive<CommentFloorReplyState>({
      list: [],
      hasMore: true,
      loadingInitial: false,
      loadingMore: false,
      expanded: false,
    }));
    if (state.loadingInitial || state.loadingMore) return;

    if (loadMore) state.loadingMore = true;
    else state.loadingInitial = true;

    const contextKey = makeContextKey(track, sourceId.value);
    const token = requestToken;
    try {
      const result = await window.api.comments.replies({
        sourceId: sourceId.value,
        track: toRaw(track),
        commentId: item.id,
        threadId: item.threadId,
        limit: REPLY_LIMIT,
        cursor: loadMore ? state.nextCursor : undefined,
      });
      if (!result.ok) throw new Error(result.error);
      if (!isContextCurrent(token, contextKey)) return;
      if (floorReplies[item.id] !== state) return;

      const seen = new Set(state.list.map((entry) => entry.id));
      for (const reply of result.data.list) {
        if (!seen.has(reply.id)) {
          seen.add(reply.id);
          state.list.push(reply);
        }
      }
      state.hasMore = result.data.hasMore;
      state.nextCursor = result.data.nextCursor;
      if (!loadMore) state.expanded = state.list.length > 0;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      state.loadingInitial = false;
      state.loadingMore = false;
    }
  };

  /** 展开楼中楼回复：已有缓存直接展开，否则先拉取首批再展开 */
  const handleExpandReplies = (item: MusicCommentItem): void => {
    const state = floorReplies[item.id];
    if (state?.list.length) {
      state.expanded = true;
      return;
    }
    void fetchReplies(item, false);
  };

  /** 收起指定评论的楼中楼回复 */
  const collapseReplies = (item: MusicCommentItem): void => {
    const state = floorReplies[item.id];
    if (state) state.expanded = false;
  };

  /** 切换语音转写文本展开状态 */
  const toggleTranscript = (item: MusicCommentItem): void => {
    if (expandedTranscripts.has(item.id)) expandedTranscripts.delete(item.id);
    else expandedTranscripts.add(item.id);
  };

  /** 判断语音转写文本是否已展开 */
  const isTranscriptExpanded = (item: MusicCommentItem): boolean =>
    expandedTranscripts.has(item.id);

  /** 判断评论语音是否为当前容器激活项 */
  const isVoiceActive = (item: MusicCommentItem): boolean =>
    activeVoiceId.value === item.id && activeVoiceOwner.value === options.voiceOwner;

  /** 判断指定评论的语音是否正在播放 */
  const isVoicePlaying = (item: MusicCommentItem): boolean =>
    isVoiceActive(item) && voicePlaying.value;

  /** 获取评论语音总时长（毫秒），激活时优先使用真实元数据时长 */
  const voiceTotal = (item: MusicCommentItem): number =>
    isVoiceActive(item) && voiceDuration.value > 0
      ? voiceDuration.value
      : (item.voice?.duration ?? 0);

  /** 获取评论语音当前展示进度（毫秒） */
  const voiceProgress = (item: MusicCommentItem): number =>
    draggingVoice.value?.id === item.id
      ? draggingVoice.value.timeMs
      : isVoiceActive(item)
        ? voiceCurrentTime.value
        : 0;

  /** 播放或暂停评论语音，附带当前容器归属 */
  const handleToggleVoice = (item: MusicCommentItem): void => {
    if (!item.voice?.url) return;
    void toggleVoice(item.id, item.voice.url, {
      duration: item.voice.duration,
      owner: options.voiceOwner,
      onError: () => toast.error(t("comments.voiceFailed")),
    });
  };

  /** 拖动结束后定位评论语音播放进度 */
  const handleVoiceSeek = (item: MusicCommentItem, value: number): void => {
    draggingVoice.value = null;
    if (!item.voice?.url) return;
    void seekVoice(item.id, item.voice.url, value, {
      duration: item.voice.duration,
      owner: options.voiceOwner,
      onError: () => toast.error(t("comments.voiceFailed")),
    });
  };

  /** 开始拖动语音进度条 */
  const handleVoiceDragStart = (item: MusicCommentItem, value: number): void => {
    draggingVoice.value = { id: item.id, timeMs: value };
  };

  /** 拖动语音进度条过程中同步临时进度 */
  const handleVoiceChange = (item: MusicCommentItem, value: number): void => {
    if (draggingVoice.value?.id === item.id) draggingVoice.value.timeMs = value;
  };

  /** 判断指定评论的语音进度条滑块是否常显 */
  const isVoiceThumbVisible = (item: MusicCommentItem): boolean =>
    isVoiceActive(item) || draggingVoice.value?.id === item.id;

  /** 判断指定评论是否正在拖动语音进度条 */
  const isVoiceDragging = (item: MusicCommentItem): boolean => draggingVoice.value?.id === item.id;

  /** 获取指定评论的楼中楼状态 */
  const getFloorReplies = (item: MusicCommentItem): CommentFloorReplyState | undefined =>
    floorReplies[item.id];

  watch(
    () => options.active.value,
    (open) => {
      if (open) void openSession();
      else {
        sessionToken += 1;
        sortBySource.clear();
        resetList(true);
      }
    },
    { immediate: true },
  );

  if (options.preserveSourceOnTrackChange) {
    watch(
      () => makeTrackKey(options.track.value),
      (nextKey) => {
        if (!options.active.value || nextKey === sessionTrackKey) return;
        sessionTrackKey = nextKey;
        sessionToken += 1;
        if (!nextKey) {
          resetList(true);
          return;
        }
        if (!sourceId.value) {
          void openSession();
          return;
        }
        void refresh();
      },
    );
  }

  onScopeDispose(() => {
    disposed = true;
    sessionToken += 1;
    resetList(true);
  });

  return {
    sources,
    sourceId,
    sourceTabs,
    sourceOptions,
    selectedSource,
    sourcePlatform,
    currentSort,
    sortOptions,
    items,
    currentPage,
    nextCursor,
    hasMore,
    loading,
    loadingMore,
    error,
    loadMoreError,
    floorReplies,
    expandedTranscripts,
    draggingVoice,
    voicePlaying,
    resetList,
    fetchPage,
    refresh,
    openSession,
    selectSource,
    selectSort,
    loadMore,
    retryLoadMore,
    canExpandReplies,
    fetchReplies,
    handleExpandReplies,
    collapseReplies,
    toggleTranscript,
    isTranscriptExpanded,
    isVoiceActive,
    isVoicePlaying,
    voiceTotal,
    voiceProgress,
    handleToggleVoice,
    handleVoiceSeek,
    handleVoiceDragStart,
    handleVoiceChange,
    isVoiceThumbVisible,
    isVoiceDragging,
    getFloorReplies,
  };
};

/** 评论列表提供给单条评论项的操作与状态接口 */
export type CommentFeedContext = ReturnType<typeof useCommentFeed>;
