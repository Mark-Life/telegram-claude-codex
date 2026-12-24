import { InlineKeyboard } from "grammy";

import { syncAccessSnapshot } from "../access/audit";
import { accessOf } from "../access/context";
import type { AccessInfo } from "../access/context";
import { isOwner } from "../access/tier";
import type { GroupAccess } from "../db";
import { getGroupAccess, setGroupAccess } from "../db/bridge";
import { t } from "../i18n";
import { logInfo } from "../log";
import type { HandlerDeps } from "./deps";

/** The levels above the default, each asked about before it is set. */
export type RaisedAccess = Exclude<GroupAccess, "guest">;

export const GROUP_ACCESS_CONFIRM_RE =
  /^groupaccess:(?<level>executor|owner):(?<chatId>-?\d+)$/u;

/** What `/groupaccess` answers: a text, and the confirm button when raising. */
export type GroupAccessReply =
  | {
      readonly kind: "confirm";
      readonly level: RaisedAccess;
      readonly text: string;
    }
  | { readonly kind: "text"; readonly text: string };

interface GroupAccessStore {
  read: (chatId: number) => Promise<GroupAccess>;
  write: (input: { access: GroupAccess; chatId: number }) => Promise<void>;
}

const text = (body: string): GroupAccessReply => ({ kind: "text", text: body });

/**
 * `/groupaccess [owner|executor|guest]` in a group, the owner's alone. No
 * word shows the level; `guest` lowers at once; the other two only ask, and
 * the owner's press on the warning sets the level.
 */
export const groupAccessCommand = async (
  input: { access: AccessInfo; chatId: number; word: string },
  store: GroupAccessStore
): Promise<GroupAccessReply> => {
  const copy = t().groupAccess;
  if (!isOwner(input.access.tier)) {
    return text(t().notForYou);
  }
  if (input.access.surface !== "group") {
    return text(t().workspace.onlyInGroup);
  }
  const current = await store.read(input.chatId);
  if (input.word === "" || input.word === current) {
    return text(copy.current[current]);
  }
  if (input.word === "guest") {
    await store.write({ access: "guest", chatId: input.chatId });
    return text(copy.lowered);
  }
  return input.word === "executor" || input.word === "owner"
    ? { kind: "confirm", level: input.word, text: copy.warning[input.word] }
    : text(copy.usage);
};

/** The owner's press on the warning: raise the group it was sent in. */
export const confirmGroupAccess = async (
  input: {
    access: AccessInfo;
    chatId: number;
    level: RaisedAccess;
    pressedIn: number;
  },
  store: Pick<GroupAccessStore, "write">
) => {
  if (
    !isOwner(input.access.tier) ||
    input.access.surface !== "group" ||
    input.chatId !== input.pressedIn
  ) {
    return false;
  }
  await store.write({ access: input.level, chatId: input.chatId });
  return true;
};

const store: GroupAccessStore = {
  read: getGroupAccess,
  write: async (input) => {
    await setGroupAccess(input);
    await syncAccessSnapshot();
    logInfo(`Group ${input.chatId} access set to ${input.access}`);
  },
};

export const registerGroupAccessHandlers = ({ bot }: HandlerDeps) => {
  bot.command("groupaccess", async (ctx) => {
    const chatId = ctx.chat.id;
    const reply = await groupAccessCommand(
      { access: accessOf(ctx), chatId, word: ctx.match.trim() },
      store
    );
    await ctx.reply(
      reply.text,
      reply.kind === "confirm"
        ? {
            reply_markup: new InlineKeyboard().text(
              t().groupAccess.confirm,
              `groupaccess:${reply.level}:${chatId}`
            ),
          }
        : {}
    );
  });

  bot.callbackQuery(GROUP_ACCESS_CONFIRM_RE, async (ctx) => {
    const [, word, chatId] = ctx.match;
    const level = word === "owner" ? "owner" : "executor";
    const raised = await confirmGroupAccess(
      {
        access: accessOf(ctx),
        chatId: Number(chatId),
        level,
        pressedIn: ctx.chat?.id ?? 0,
      },
      store
    );
    if (!raised) {
      await ctx.answerCallbackQuery({ text: t().notYourButton });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(t().groupAccess.raised[level]);
  });
};
