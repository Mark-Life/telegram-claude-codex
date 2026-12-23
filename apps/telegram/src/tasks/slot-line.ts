import type { RunOptions } from "@workspace/agent/types";

import { canStartNow } from "../handlers/agent-bridge";

/**
 * The task fires waiting for a run slot, by the order they fired. The run
 * registry has no queue of its own: a run there starts now or fails, which is
 * what a chat wants. A waiting fire takes only a slot any run of its priority
 * could take, and never while a fire ahead of it could take one.
 */

type Priority = RunOptions["access"]["priority"];

/** One fire's place: its number in the firing order, and its priority. */
interface Place {
  order: number;
  priority: Priority;
}

const line = new Map<Place["order"], Priority>();

/** Whether the fire may start now. */
export const slotFree = ({ order, priority }: Place) =>
  canStartNow(priority) &&
  ![...line].some(([other, theirs]) => other < order && canStartNow(theirs));

export const joinLine = ({ order, priority }: Place) => {
  line.set(order, priority);
};

export const leaveLine = (order: Place["order"]) => {
  line.delete(order);
};
