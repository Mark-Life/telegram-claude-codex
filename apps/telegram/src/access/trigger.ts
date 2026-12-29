import { heardCallName } from "./call-name";

/**
 * Why the bot would answer in a group. `call_name` is a candidate only: the
 * name was spoken, but a judge still decides whether the bot was addressed.
 */
export type Trigger = "call_name" | "mention" | "none" | "reply";

/** What a group message carries that could make the bot answer. */
export interface TriggerInput {
  botId: number;
  botUsername: string | undefined;
  /** Every name the bot answers to; see `loadHeardNames`. */
  callNames: readonly string[];
  replyToUserId: number | undefined;
  text: string;
}

const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\]/gu;

/**
 * Whether the text holds `@username` as a whole handle, not part of a longer
 * one or of an e-mail address. `/cmd@username` addresses the bot too.
 */
const mentions = (text: string, username: string) => {
  const handle = username.replaceAll(REGEXP_SPECIALS, String.raw`\$&`);
  return new RegExp(
    `(?:(?<![A-Za-z0-9_])|(?<=(?:^|\\s)/[A-Za-z0-9_]+))@${handle}(?![A-Za-z0-9_])`,
    "iu"
  ).test(text);
};

/**
 * The trigger a group message carries. A mention or a reply to the bot is an
 * unambiguous address; the call name is a maybe. Anything else is chatter the
 * bot only listens to.
 */
export const detectTrigger = (input: TriggerInput): Trigger => {
  const username = input.botUsername;
  if (
    username !== undefined &&
    username.length > 0 &&
    mentions(input.text, username)
  ) {
    return "mention";
  }
  if (input.replyToUserId === input.botId) {
    return "reply";
  }
  return heardCallName(input.text, input.callNames) === undefined
    ? "none"
    : "call_name";
};
