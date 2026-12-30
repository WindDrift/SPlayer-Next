import type { InjectionKey } from "vue";
import { inject, provide } from "vue";
import type { CommentFeedContext } from "@/composables/useCommentFeed";

const commentFeedContextKey: InjectionKey<CommentFeedContext> = Symbol("comment-feed-context");

/**
 * 向评论项子树提供当前容器的评论数据与交互上下文
 * @param context - 当前容器 useCommentFeed 返回的实例
 */
export const provideCommentFeed = (context: CommentFeedContext): void => {
  provide(commentFeedContextKey, context);
};

/**
 * 获取当前容器的评论数据与交互上下文
 * @returns 上层提供的评论上下文
 */
export const useCommentFeedContext = (): CommentFeedContext => {
  const context = inject(commentFeedContextKey);
  if (!context) throw new Error("CommentItem must be used within a comment feed provider");
  return context;
};
