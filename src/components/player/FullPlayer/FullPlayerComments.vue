<script setup lang="ts">
import IconLucideArrowUpDown from "~icons/lucide/arrow-up-down";
import IconLucideChevronDown from "~icons/lucide/chevron-down";
import IconLucideRefreshCw from "~icons/lucide/refresh-cw";
import IconLucideX from "~icons/lucide/x";
import type { SVirtualListExposed } from "@/components/ui/SVirtualList.vue";
import CommentItem from "@/components/comments/CommentItem.vue";
import { provideCommentFeed } from "@/components/comments/context";
import { useCommentFeed } from "@/composables/useCommentFeed";
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useFullPlayer } from "./context";

const emit = defineEmits<{ close: [] }>();

const { t } = useI18n();
const status = useStatusStore();
const media = useMediaStore();
const { onBarEnter, onBarLeave } = useFullPlayer();

const displayTrack = computed(() => media.track ?? status.currentTrack);
const artistNames = computed(() =>
  displayTrack.value?.artists.map((artist) => artist.name).join(" / "),
);

const virtualListRef = ref<SVirtualListExposed | null>(null);

const feed = useCommentFeed({
  track: displayTrack,
  active: computed(() => status.fullCommentsOpen),
  voiceOwner: "inline",
  preserveSourceOnTrackChange: true,
  scrollListToTop: (top, behavior) => virtualListRef.value?.scrollTo(top, behavior),
});

provideCommentFeed(feed);

const {
  sources,
  sourceId,
  sourceOptions,
  currentSort,
  sortOptions,
  items,
  loading,
  loadingMore,
  hasMore,
  error,
  loadMoreError,
} = feed;

const selectedSourceLabel = computed(
  () => sourceOptions.value.find((option) => option.value === sourceId.value)?.label ?? "",
);

let autoFillPages = 0;

/** 关闭内嵌评论面板 */
const handleClose = (): void => emit("close");

/**
 * 首屏内容不足以撑满可视区域且仍有下一页时自动续载
 */
const fillViewportIfNeeded = async (): Promise<void> => {
  await nextTick();
  const el = virtualListRef.value?.scrollRef;
  // 未测量出可视高度或连续自动续载已达上限时不自动拉页，交由用户手动滚动触发
  if (!el || el.clientHeight <= 0 || autoFillPages >= 5) return;
  if (
    status.fullCommentsOpen &&
    hasMore.value &&
    !loading.value &&
    !loadingMore.value &&
    !loadMoreError.value &&
    el.scrollHeight <= el.clientHeight + 8
  ) {
    autoFillPages += 1;
    feed.loadMore();
  }
};

watch(
  [() => items.value.length, loading, loadingMore],
  ([, isLoading, isLoadingMore], previous) => {
    // 首页加载结束（首次请求完成）时重置自动填充计数
    if (previous?.[1] && !isLoading && !isLoadingMore) autoFillPages = 0;
    void fillViewportIfNeeded();
  },
  { flush: "post" },
);

onBeforeUnmount(() => {
  // v-if 卸载时若指针仍在面板内不会触发 mouseleave，主动释放顶底栏悬停锁定
  onBarLeave();
});
</script>

<template>
  <div
    class="flex h-full w-full flex-col text-cover"
    data-player-inline-comments
    @mouseenter="onBarEnter"
    @mouseleave="onBarLeave"
  >
    <div class="shrink-0 flex items-start justify-between gap-3 pl-1 pr-2 pb-3">
      <div class="flex min-w-0 items-center gap-3">
        <SImg
          v-if="displayTrack?.cover"
          :src="displayTrack.cover"
          class="size-12 shrink-0 rounded-lg"
          alt=""
        />
        <div v-else class="size-12 shrink-0 rounded-lg bg-cover/14" />
        <div class="min-w-0">
          <h2 class="m-0 truncate text-xl font-semibold leading-tight">
            {{ t("comments.name") }}
          </h2>
          <div class="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-cover/55">
            <span class="truncate">{{ displayTrack?.title }}</span>
            <template v-if="artistNames">
              <span class="shrink-0 text-cover/30">·</span>
              <span class="truncate">{{ artistNames }}</span>
            </template>
          </div>
        </div>
      </div>
      <div class="shrink-0 flex items-center gap-2">
        <SButton
          data-action="refresh-comments"
          type="cover"
          variant="secondary"
          round
          :size="40"
          :loading="loading"
          @click="feed.refresh"
        >
          <template #icon><IconLucideRefreshCw /></template>
        </SButton>
        <SButton
          data-action="close-comments"
          type="cover"
          variant="secondary"
          round
          :size="40"
          :title="t('common.close')"
          :aria-label="t('common.close')"
          @click="handleClose"
        >
          <template #icon><IconLucideX /></template>
        </SButton>
      </div>
    </div>

    <div class="shrink-0 flex flex-wrap items-center gap-2 pl-1 pr-2 pb-2">
      <SPopselect
        v-if="sourceOptions.length"
        :model-value="sourceId"
        :options="sourceOptions"
        :disabled="sourceOptions.length <= 1 || loading"
        align="start"
        cover
        @update:model-value="(key) => feed.selectSource(String(key))"
      >
        <template #trigger>
          <SButton
            type="cover"
            variant="secondary"
            size="small"
            :disabled="sourceOptions.length <= 1"
          >
            <span class="max-w-40 truncate">{{ selectedSourceLabel }}</span>
            <IconLucideChevronDown v-if="sourceOptions.length > 1" class="size-3.5 text-cover/70" />
          </SButton>
        </template>
      </SPopselect>

      <SPopselect
        v-if="sortOptions.length > 1"
        :model-value="currentSort"
        :options="sortOptions"
        align="start"
        cover
        @update:model-value="feed.selectSort"
      >
        <template #trigger>
          <SButton type="cover" variant="ghost" size="small">
            <template #icon><IconLucideArrowUpDown /></template>
          </SButton>
        </template>
      </SPopselect>
    </div>

    <div
      class="relative min-h-0 flex-1"
      :style="{
        maskImage:
          'linear-gradient(180deg, transparent 0px, #000 24px, #000 calc(100% - 24px), transparent 100%)',
      }"
    >
      <div
        v-if="!sources.length || (items.length === 0 && !error)"
        class="flex h-full items-center justify-center px-4 text-center text-cover/55"
      >
        <div v-if="loading && sources.length">
          <SLoading class="mx-auto mb-3 block text-4xl text-cover/60" />
          <div class="text-sm">{{ t("comments.loading") }}</div>
        </div>
        <div v-else>
          <IconLucideMessageCircleOff class="mx-auto mb-3 size-12 opacity-30" />
          <div class="text-sm">
            {{ t(sources.length ? "comments.empty" : "comments.noSource") }}
          </div>
        </div>
      </div>

      <div
        v-else-if="error && items.length === 0"
        class="flex h-full flex-col items-center justify-center gap-3 px-4"
      >
        <div class="text-center text-sm text-cover/60">{{ error }}</div>
        <SButton type="cover" variant="outline" @click="feed.refresh">
          {{ t("common.retry") }}
        </SButton>
      </div>

      <SVirtualList
        v-else
        ref="virtualListRef"
        :items="items"
        :item-height="112"
        :padding-top="12"
        :padding-bottom="20"
        :get-item-key="(item) => item.id"
        cover
        @reach-bottom="feed.loadMore"
      >
        <template #default="{ item }">
          <CommentItem :item="item" cover />
        </template>

        <template #footer>
          <div class="flex items-center justify-center px-3 py-3 text-xs text-cover/55">
            <div v-if="loadingMore" class="flex items-center gap-2">
              <SLoading class="text-base text-cover/70" />
              <span>{{ t("comments.loadingMore") }}</span>
            </div>
            <div v-else-if="loadMoreError" class="flex flex-wrap items-center justify-center gap-2">
              <span class="break-all">{{ loadMoreError }}</span>
              <SButton
                variant="text"
                size="auto"
                type="cover"
                class="text-xs font-medium"
                @click="feed.retryLoadMore"
              >
                {{ t("common.retry") }}
              </SButton>
            </div>
            <span v-else-if="!hasMore">{{ t("comments.noMore") }}</span>
          </div>
        </template>
      </SVirtualList>
    </div>
  </div>
</template>
