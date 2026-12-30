<script setup lang="ts">
import { useStatusStore } from "@/stores/status";
import { useMediaStore } from "@/stores/media";
import { useSettingsStore } from "@/stores/settings";
import FullPlayerComments from "../../FullPlayerComments.vue";

const status = useStatusStore();
const media = useMediaStore();
const settings = useSettingsStore();

const hasLyric = computed(() => media.parsedLyric.length > 0 || media.lyricLoading);
const isCommentsOpen = computed(() => status.fullCommentsOpen);
const isLyricCommentMode = computed(
  () => isCommentsOpen.value && settings.player.fullCommentsMode === "lyric",
);

/** 全屏歌词没有隐藏歌词的入口，歌词仅让位给播放队列或在 cover 模式下让位给评论 */
const lyricVisible = computed(
  () =>
    hasLyric.value && !status.fullQueueOpen && !(isCommentsOpen.value && !isLyricCommentMode.value),
);
</script>

<template>
  <PlayerTopBar />
  <div class="absolute top-14 inset-x-0 bottom-20">
    <div
      class="group absolute top-0 bottom-0 flex flex-col transition-[width,left,padding,opacity] duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
      :class="[
        isLyricCommentMode ? 'left-0 w-1/2 px-20' : 'left-0 w-full px-20',
        status.fullQueueOpen || (isCommentsOpen && !isLyricCommentMode)
          ? 'opacity-0 pointer-events-none'
          : 'opacity-100',
      ]"
    >
      <PlayerLyric :visible="lyricVisible">
        <template #header>
          <div class="shrink-0 pt-2 pb-6">
            <PlayerData simple />
          </div>
        </template>
      </PlayerLyric>
      <LyricActions />
    </div>
    <!-- 播放队列 -->
    <div
      class="absolute inset-y-0 right-0 w-1/2 pl-4 py-6 flex items-center"
      :class="status.fullQueueOpen ? '' : 'pointer-events-none'"
    >
      <Transition
        enter-active-class="transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
        leave-to-class="opacity-0"
      >
        <div v-if="status.fullQueueOpen" class="w-full h-full">
          <QueuePanel @close="status.fullQueueOpen = false" />
        </div>
      </Transition>
    </div>
    <!-- 内嵌评论：固定右半屏，按模式替换全宽歌词或保留左半屏歌词并排 -->
    <div
      class="absolute inset-y-0 right-0 w-1/2 pl-4 pr-6 py-6"
      :class="isCommentsOpen ? '' : 'pointer-events-none'"
    >
      <Transition
        enter-active-class="transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-600 ease-[cubic-bezier(0.4,0,0.2,1)]"
        leave-to-class="opacity-0"
      >
        <div v-if="isCommentsOpen" class="w-full h-full">
          <FullPlayerComments @close="status.fullCommentsOpen = false" />
        </div>
      </Transition>
    </div>
  </div>
  <PlayerBottomBar />
</template>
