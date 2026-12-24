import { ChatPostsRepo } from "@workspace/db";
import type { PostSource } from "@workspace/db";
import { Effect } from "effect";

import type { Route } from "./route";

/** A recurring task as the poster of its report or notice. */
export const postedByTask = (task: { readonly title: string }): PostSource => ({
  name: task.title,
  source: "task",
});

/**
 * Keep what the bot just posted outside a chat's own conversation, so that
 * conversation's next turn is told (`withUnseenPosts`). Never fails: the
 * message is already in the chat, and a lost row costs one line of context.
 */
export const notePost = (input: {
  messageId: number;
  postedBy: PostSource;
  route: Route;
  text: string;
}) =>
  ChatPostsRepo.use((repo) =>
    repo.add({
      ...input.postedBy,
      ...input.route,
      messageId: input.messageId,
      text: input.text,
    })
  ).pipe(
    Effect.catchCause((cause) => Effect.logWarning("chat post not kept", cause))
  );
