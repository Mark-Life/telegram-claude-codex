/**
 * Who the owner and the people a run works for are, as a run names them:
 * the Telegram name and @username the bot last saw. The access middleware
 * notes every sender; the owner is also read once at boot, so an executor's
 * run can name the owner before the owner has written.
 */
import type { RunPerson, RunUser } from "@workspace/agent/types";
import type { User } from "grammy/types";

import type { Tier } from "./access/tier";
import { tgBestEffort } from "./telegram/bridge";

/** How many senders are remembered; the oldest is forgotten first. */
const MAX_PEOPLE = 500;

interface OwnerId {
  id?: number;
}

const seen = new Map<number, RunPerson>();
const owner: OwnerId = {};

const nameOf = (user: Pick<User, "first_name" | "last_name">) =>
  [user.first_name, user.last_name]
    .filter((part) => part !== undefined && part.length > 0)
    .join(" ");

/** Note a sender's name and @username. */
export const notePerson = (
  user: Pick<User, "first_name" | "id" | "last_name" | "username">
) => {
  const name = nameOf(user);
  seen.delete(user.id);
  seen.set(user.id, {
    id: user.id,
    name: name.length === 0 ? undefined : name,
    username: user.username,
  });
  if (seen.size > MAX_PEOPLE) {
    const [oldest] = seen.keys();
    if (oldest !== undefined) {
      seen.delete(oldest);
    }
  }
};

/** A user as last seen: the id alone when never seen. */
export const personOf = (id: number): RunPerson => seen.get(id) ?? { id };

/** Read the owner's profile once at boot; a failure leaves the id alone. */
export const primeOwner = async (ownerId: number) => {
  owner.id = ownerId;
  const chat = await tgBestEffort(
    "getChat",
    async (api) => await api.getChat(ownerId)
  );
  if (chat?.type === "private" && !seen.has(ownerId)) {
    notePerson({ ...chat, first_name: chat.first_name ?? "" });
  }
};

/** The owner as last seen; empty before boot read it. */
export const ownerPerson = (): RunPerson =>
  owner.id === undefined ? {} : personOf(owner.id);

/** The tier as a run tells it apart. */
export const runTierOf = (tier: Tier) =>
  tier === "owner" || tier === "executor" ? tier : "other";

/** The person a run works for, with the tier a run tells apart. */
export const runUserOf = (input: {
  id: number;
  tier: Tier;
  /** The @username a grant stored, for one the bot has not seen. */
  username?: string;
}): RunUser => {
  const seenAs = personOf(input.id);
  return {
    id: input.id,
    name: seenAs.name,
    tier: runTierOf(input.tier),
    username: seenAs.username ?? input.username,
  };
};
