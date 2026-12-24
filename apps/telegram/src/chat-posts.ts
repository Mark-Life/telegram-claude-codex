import { ChatPostsRepo } from "@workspace/db";
import type { ChatPost } from "@workspace/db";
import { Effect } from "effect";

import { logPersistenceError } from "./db/bridge";
import { promptCopy } from "./i18n";
import { runtime } from "./runtime";
import type { Route } from "./telegram/route";

/** How many posts a turn is told of, newest kept, and how much of each. */
const POSTS_SHOWN = 3;
const POST_MAX_CHARS = 2000;

const postLine = ({ name, postedAt, source, text }: ChatPost) => {
  const clipped =
    text.length > POST_MAX_CHARS ? `${text.slice(0, POST_MAX_CHARS)}...` : text;
  const from = promptCopy().posts.from[source](JSON.stringify(name));
  return `${new Date(postedAt).toISOString()} ${from}: ${JSON.stringify(clipped)}`;
};

/** What was posted here since the conversation's last turn, as a run reads it. */
export const chatPostsBlock = (posts: readonly ChatPost[]) => {
  const copy = promptCopy().posts;
  const older = posts.length - POSTS_SHOWN;
  return [
    `[${copy.tag}]`,
    copy.note,
    ...(older > 0 ? [copy.older(older)] : []),
    ...posts.slice(-POSTS_SHOWN).map(postLine),
    `[/${copy.tag}]`,
  ].join("\n");
};

/**
 * Put the posts this conversation never saw ahead of its next prompt, each
 * told once. The one the user replied to is quoted by the reply already. A
 * failed read leaves the prompt as it is.
 */
export const withUnseenPosts = async (input: {
  prompt: string;
  repliedTo: number | undefined;
  route: Route;
}) => {
  const { chatId, threadId } = input.route;
  const taken = await runtime.runPromise(
    ChatPostsRepo.use((repo) => repo.take({ chatId, threadId })).pipe(
      Effect.tapErrorTag("PersistenceError", logPersistenceError),
      Effect.orElseSucceed((): readonly ChatPost[] => [])
    )
  );
  const posts = taken.filter(({ messageId }) => messageId !== input.repliedTo);
  return posts.length === 0
    ? input.prompt
    : `${chatPostsBlock(posts)}\n\n${input.prompt}`;
};
