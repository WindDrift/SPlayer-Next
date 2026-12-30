<script setup lang="ts">
import type { SVirtualListExposed } from "@/components/ui/SVirtualList.vue";
import CommentItem from "@/components/comments/CommentItem.vue";
import { provideCommentFeed } from "@/components/comments/context";
import { useCommentFeed } from "@/composables/useCommentFeed";
import { useStatusStore } from "@/stores/status";

const { t } = useI18n();
const status = useStatusStore();
const virtualListRef = ref<SVirtualListExposed | null>(null);

const feed = useCommentFeed({
  track: computed(() => status.commentsTrack),
  active: computed(() => status.commentsOpen),
  voiceOwner: "dialog",
  scrollListToTop: (top, behavior) => virtualListRef.value?.scrollTo(top, behavior),
});

provideCommentFeed(feed);

const {
  sources,
  sourceId,
  sourceTabs,
  currentSort,
  sortOptions,
  items,
  loading,
  loadingMore,
  hasMore,
  error,
  loadMoreError,
} = feed;
</script>

<template>
  <SDialog
    v-model:open="status.commentsOpen"
    :title="
      status.commentsTrack
        ? t('comments.title', { name: status.commentsTrack.title })
        : t('comments.name')
    "
    width="min(780px, 90vw)"
    height="min(680px, 82vh)"
    destroy-on-close
  >
    <div class="flex h-full min-h-0 flex-col overflow-hidden">
      <div class="flex shrink-0 items-center justify-between gap-3 px-5 pb-2">
        <div class="min-w-0 flex-1 overflow-x-auto">
          <STabs
            v-if="sourceTabs.length"
            :model-value="sourceId"
            :tabs="sourceTabs"
            type="bar"
            size="medium"
            @update:model-value="(key) => feed.selectSource(String(key))"
          />
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <SPopselect
            v-if="sortOptions.length > 1"
            :model-value="currentSort"
            :options="sortOptions"
            align="end"
            @update:model-value="feed.selectSort"
          >
            <template #trigger>
              <SButton variant="ghost" circle size="small">
                <template #icon><IconLucideArrowUpDown /></template>
              </SButton>
            </template>
          </SPopselect>
          <SButton variant="ghost" circle size="small" :loading="loading" @click="feed.refresh">
            <template #icon><IconLucideRefreshCw /></template>
          </SButton>
        </div>
      </div>

      <div
        v-if="!sources.length || (items.length === 0 && !error)"
        class="flex flex-1 items-center justify-center px-5 text-center text-on-surface-variant/60"
      >
        <div v-if="loading && sources.length">
          <SLoading class="mx-auto mb-3 block text-4xl text-primary/70" />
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
        class="flex flex-1 flex-col items-center justify-center gap-3 px-5"
      >
        <div class="text-sm text-on-surface-variant">{{ error }}</div>
        <SButton variant="outline" @click="feed.refresh">{{ t("common.retry") }}</SButton>
      </div>

      <div v-else class="min-h-0 flex-1">
        <SVirtualList
          ref="virtualListRef"
          :items="items"
          :item-height="112"
          :padding-top="4"
          :padding-bottom="12"
          :get-item-key="(item) => item.id"
          @reach-bottom="feed.loadMore"
        >
          <template #default="{ item }">
            <CommentItem :item="item" />
          </template>

          <template #footer>
            <div class="flex items-center justify-center px-5 py-3 text-xs text-on-surface-variant">
              <div v-if="loadingMore" class="flex items-center gap-2">
                <SLoading class="text-base text-primary" />
                <span>{{ t("comments.loadingMore") }}</span>
              </div>
              <div v-else-if="loadMoreError" class="flex items-center gap-2">
                <span>{{ loadMoreError }}</span>
                <SButton
                  variant="text"
                  size="auto"
                  type="primary"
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
  </SDialog>
</template>
