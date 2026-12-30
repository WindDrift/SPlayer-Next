<script setup lang="ts">
import { onBeforeUnmount } from "vue";
import type { MusicCommentItem } from "@shared/types/comment";
import { formatDate, formatTime } from "@/utils/time";
import { useCommentFeedContext } from "./context";

interface Props {
  /** 单条评论数据 */
  item: MusicCommentItem;
  /** 是否使用全屏播放器封面配色与紧凑宽度 */
  cover?: boolean;
}

withDefaults(defineProps<Props>(), {
  cover: false,
});

const { t } = useI18n();
const feed = useCommentFeedContext();

const [DefineVoice, CommentVoice] = createReusableTemplate<{ item: MusicCommentItem }>();

// 只观察已挂载的转写段落，短文本不显示展开按钮
const transcriptObserver = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    target.toggleAttribute("data-overflow", target.scrollHeight > target.clientHeight);
  }
});

const vTranscript = {
  /** 挂载转写行观察，容器宽度变化时更新溢出标记 */
  mounted(el: HTMLElement) {
    transcriptObserver.observe(el);
  },
  /** 虚拟列表回收行时解除转写行观察 */
  beforeUnmount(el: HTMLElement) {
    transcriptObserver.unobserve(el);
  },
};

onBeforeUnmount(() => {
  transcriptObserver.disconnect();
});
</script>

<template>
  <DefineVoice v-slot="{ item: voiceItem }">
    <template v-if="voiceItem.voice">
      <div
        class="mt-2.5 flex items-center gap-3 rounded-full py-1.5 pl-1.5 pr-3.5"
        :class="cover ? 'w-full max-w-84 bg-cover/10' : 'w-84 max-w-full bg-on-surface/5'"
      >
        <SButton
          circle
          size="small"
          :type="cover ? 'cover' : 'primary'"
          :variant="cover ? 'secondary' : 'filled'"
          @click="feed.handleToggleVoice(voiceItem)"
        >
          <template #icon>
            <IconLucidePause v-if="feed.isVoicePlaying(voiceItem)" />
            <IconLucidePlay v-else />
          </template>
        </SButton>
        <SSlider
          class="min-w-0 flex-1"
          :model-value="feed.voiceProgress(voiceItem)"
          :min="0"
          :max="feed.voiceTotal(voiceItem) || 1"
          :disabled="!feed.voiceTotal(voiceItem)"
          :step="100"
          :track-height="4"
          :thumb-size="10"
          :always-show-thumb="feed.isVoiceThumbVisible(voiceItem)"
          :show-popover="false"
          :cover="cover"
          @drag-start="(val) => feed.handleVoiceDragStart(voiceItem, val)"
          @change="(val) => feed.handleVoiceChange(voiceItem, val)"
          @drag-end="(val) => feed.handleVoiceSeek(voiceItem, val)"
        />
        <span
          class="shrink-0 tabular-nums"
          :class="cover ? 'text-[11px] text-cover/55' : 'text-xs text-on-surface-variant'"
        >
          {{ formatTime(feed.voiceProgress(voiceItem)) }} /
          {{ feed.voiceTotal(voiceItem) ? formatTime(feed.voiceTotal(voiceItem)) : "--:--" }}
        </span>
      </div>

      <div
        v-if="voiceItem.voice.transcript || voiceItem.voice.tag"
        class="mt-1.5 flow-root rounded-lg px-3 py-2 text-[13px] leading-5"
        :class="cover ? 'bg-cover/8 text-cover/75' : 'bg-on-surface/5 text-on-surface-variant'"
      >
        <template v-if="voiceItem.voice.transcript">
          <p
            v-transcript
            class="select-text whitespace-pre-wrap break-words"
            :class="{ 'line-clamp-2': !feed.isTranscriptExpanded(voiceItem) }"
          >
            {{ voiceItem.voice.transcript }}
          </p>
          <button
            class="transcript-toggle float-right ml-2 cursor-pointer border-none bg-transparent p-0 text-xs leading-5"
            :class="
              cover
                ? 'text-cover/60 hover:text-cover'
                : 'text-on-surface-variant hover:text-primary'
            "
            :aria-expanded="feed.isTranscriptExpanded(voiceItem)"
            @click="feed.toggleTranscript(voiceItem)"
          >
            {{
              t(
                feed.isTranscriptExpanded(voiceItem)
                  ? "comments.collapseTranscript"
                  : "comments.expandTranscript",
              )
            }}
          </button>
        </template>
        <div
          v-if="voiceItem.voice.tag"
          class="flex items-center gap-1 text-xs leading-5"
          :class="cover ? 'text-cover/45' : 'text-on-surface-variant/70'"
        >
          <IconLucideHeadphones
            v-if="voiceItem.voice.tag.startsWith('🎧')"
            class="size-3.5 shrink-0"
          />
          {{ voiceItem.voice.tag.replace(/^🎧️?\s*/u, "") }}
        </div>
      </div>
    </template>
  </DefineVoice>

  <div :class="cover ? 'flex gap-3 py-3.5' : 'flex gap-3.5 pl-5 pr-3.5 py-3.5'">
    <SImg
      v-if="item.avatar"
      :src="item.avatar"
      class="shrink-0 rounded-full"
      :class="[cover ? 'size-8 ring-1 ring-cover/15' : 'size-9 ring-1 ring-on-surface/8']"
      alt=""
    />
    <div
      v-else
      class="shrink-0 rounded-full"
      :class="cover ? 'size-8 bg-cover/10' : 'size-9 bg-on-surface/10'"
    />

    <div class="min-w-0 flex-1">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <div :class="cover ? 'flex flex-wrap items-center gap-1.5' : 'flex items-center gap-2'">
            <span
              class="truncate text-[13px] font-semibold leading-snug"
              :class="cover ? 'text-cover' : 'text-on-surface'"
            >
              {{ item.userName }}
            </span>
            <STag
              v-for="badge in item.badges"
              :key="badge"
              :type="cover ? 'cover' : item.isCreator ? 'primary' : 'default'"
              :variant="cover ? (item.isCreator ? 'outline' : 'soft') : 'soft'"
              size="tiny"
            >
              {{ badge }}
            </STag>
          </div>
          <div
            v-if="item.time || item.location"
            class="mt-0.5 flex items-center gap-1.5 text-xs"
            :class="cover ? 'text-cover/55' : 'text-on-surface-variant'"
          >
            <span v-if="item.time">{{ formatDate(item.time) }}</span>
            <span v-if="item.time && item.location">·</span>
            <span v-if="item.location">
              {{ t("comments.location", { location: item.location }) }}
            </span>
          </div>
        </div>

        <div
          v-if="item.likedCount != null"
          class="flex shrink-0 items-center gap-1 pt-0.5 text-xs tabular-nums"
          :class="cover ? 'text-cover/55' : 'text-on-surface-variant'"
        >
          <IconLucideThumbsUp class="size-3.5" />
          <span>{{ item.likedCount }}</span>
        </div>
      </div>

      <p
        v-if="item.text"
        class="mt-2 select-text whitespace-pre-wrap break-words text-sm leading-6"
      >
        {{ item.text }}
      </p>
      <CommentVoice v-if="item.voice" :item="item" />

      <div v-if="item.images?.length" class="mt-2.5 grid w-fit max-w-full grid-cols-3 gap-2">
        <SImg
          v-for="(image, imgIndex) in item.images"
          :key="image"
          :src="image"
          :alt="`${item.userName} ${imgIndex + 1}`"
          :class="[
            'aspect-square max-w-full rounded-lg',
            cover ? 'ring-1 ring-cover/15' : 'ring-1 ring-on-surface/8',
            item.images.length === 1 ? (cover ? 'w-40' : 'w-44') : cover ? 'w-20' : 'w-24',
          ]"
        />
      </div>

      <div
        v-if="item.reply?.length"
        class="mt-2.5 space-y-1 rounded-lg px-3 py-2 text-[13px] leading-5"
        :class="cover ? 'bg-cover/8 text-cover/75' : 'bg-on-surface/5 text-on-surface-variant'"
      >
        <div v-for="quoted in item.reply" :key="quoted.id">
          <span class="font-medium" :class="cover ? 'text-cover' : 'text-on-surface'">
            {{ quoted.userName }}：
          </span>
          <span class="select-text whitespace-pre-wrap break-words">
            {{ quoted.text }}
          </span>
        </div>
      </div>

      <div v-if="feed.canExpandReplies(item)" class="mt-2">
        <SButton
          v-if="!feed.getFloorReplies(item)?.expanded"
          variant="text"
          size="auto"
          :type="cover ? 'cover' : 'primary'"
          class="text-xs font-medium"
          @click="feed.handleExpandReplies(item)"
        >
          <span>{{ t("comments.expandReplies", { count: item.replyTotal }) }}</span>
          <SLoading v-if="feed.getFloorReplies(item)?.loadingInitial" class="size-3.5 shrink-0" />
          <IconLucideChevronDown v-else class="size-3.5 shrink-0" />
        </SButton>

        <div
          v-else-if="feed.getFloorReplies(item)?.list.length"
          class="rounded-xl"
          :class="cover ? 'bg-cover/6 px-2.5 py-2.5' : 'bg-on-surface/4 px-3.5 py-3'"
        >
          <div class="space-y-3">
            <div
              v-for="reply in feed.getFloorReplies(item)?.list ?? []"
              :key="reply.id"
              class="flex gap-2.5"
            >
              <SImg
                v-if="reply.avatar"
                :src="reply.avatar"
                class="mt-0.5 shrink-0 rounded-full"
                :class="[cover ? 'size-6 ring-1 ring-cover/15' : 'size-7 ring-1 ring-on-surface/8']"
                alt=""
              />
              <div
                v-else
                class="mt-0.5 shrink-0 rounded-full"
                :class="cover ? 'size-6 bg-cover/10' : 'size-7 bg-on-surface/10'"
              />
              <div class="min-w-0 flex-1">
                <div
                  class="flex items-center gap-1.5 text-xs"
                  :class="cover ? 'flex-wrap' : undefined"
                >
                  <span
                    class="truncate font-semibold"
                    :class="cover ? 'text-cover' : 'text-on-surface'"
                  >
                    {{ reply.userName }}
                  </span>
                  <STag
                    v-for="badge in reply.badges"
                    :key="badge"
                    :type="cover ? 'cover' : reply.isCreator ? 'primary' : 'default'"
                    :variant="cover ? (reply.isCreator ? 'outline' : 'soft') : 'soft'"
                    size="tiny"
                  >
                    {{ badge }}
                  </STag>
                  <span
                    v-if="reply.time"
                    class="shrink-0"
                    :class="cover ? 'text-cover/55' : 'text-on-surface-variant'"
                  >
                    {{ formatDate(reply.time) }}
                  </span>
                  <span
                    v-if="reply.likedCount"
                    class="ml-auto flex shrink-0 items-center gap-1 tabular-nums"
                    :class="cover ? 'text-cover/55' : 'text-on-surface-variant'"
                  >
                    <IconLucideThumbsUp class="size-3" />
                    {{ reply.likedCount }}
                  </span>
                </div>
                <p
                  v-if="reply.text"
                  class="mt-1 select-text whitespace-pre-wrap break-words text-[13px] leading-5"
                >
                  {{ reply.text }}
                </p>
                <CommentVoice v-if="reply.voice" :item="reply" />
                <div
                  v-if="reply.reply?.some((q) => q.id !== item.id)"
                  class="mt-1.5 rounded-md text-xs leading-5"
                  :class="
                    cover
                      ? 'bg-cover/8 px-2.5 py-1.5 text-cover/75'
                      : 'bg-on-surface/5 px-2.5 py-1.5 text-on-surface-variant'
                  "
                >
                  <div
                    v-for="quoted in reply.reply.filter((q) => q.id !== item.id)"
                    :key="quoted.id"
                  >
                    <span class="font-medium" :class="cover ? 'text-cover' : 'text-on-surface'">
                      {{ quoted.userName }}：
                    </span>
                    <span class="select-text whitespace-pre-wrap break-words">
                      {{ quoted.text }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="mt-2.5 flex items-center gap-4" :class="cover ? 'pl-8' : 'pl-9.5'">
            <SButton
              v-if="feed.getFloorReplies(item)?.hasMore"
              variant="text"
              size="auto"
              :type="cover ? 'cover' : 'primary'"
              class="text-xs font-medium"
              @click="feed.fetchReplies(item, true)"
            >
              <span>{{ t("comments.loadMoreReplies") }}</span>
              <SLoading v-if="feed.getFloorReplies(item)?.loadingMore" class="size-3.5 shrink-0" />
            </SButton>
            <SButton
              variant="text"
              size="auto"
              :type="cover ? 'cover' : 'default'"
              class="text-xs font-medium"
              :class="cover ? undefined : 'text-on-surface-variant'"
              @click="feed.collapseReplies(item)"
            >
              <span :class="cover ? 'text-cover/70' : undefined">
                {{ t("comments.collapseReplies") }}
              </span>
              <IconLucideChevronUp class="size-3.5 shrink-0" />
            </SButton>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
p:not([data-overflow]) + .transcript-toggle[aria-expanded="false"] {
  display: none;
}
</style>
