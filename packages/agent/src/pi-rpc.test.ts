import { describe, expect, test } from "bun:test";

import { Schema } from "effect";

import { openPiRpc } from "./pi-rpc";

/**
 * A stand-in for pi: it asks one extension dialog, then reports the first
 * line it reads back as an `echo` record.
 */
const ASKS_A_DIALOG = `
process.stdout.write(JSON.stringify({ type: "extension_ui_request", id: "d-1", method: "confirm", title: "Allow?" }) + "\\n");
for await (const chunk of Bun.stdin.stream()) {
  const line = new TextDecoder().decode(chunk).split("\\n")[0];
  process.stdout.write(JSON.stringify({ type: "echo", line }) + "\\n");
  break;
}
`;

const decodeEcho = Schema.decodeUnknownSync(
  Schema.Struct({ line: Schema.String })
);

describe("openPiRpc", () => {
  test("an extension's dialog is dismissed, nobody being there to answer", async () => {
    const rpc = openPiRpc({
      argv: [process.execPath, "-e", ASKS_A_DIALOG],
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? "" },
    });
    try {
      for await (const record of rpc.records()) {
        if (record.type === "echo") {
          expect(JSON.parse(decodeEcho(record.raw).line)).toEqual({
            cancelled: true,
            id: "d-1",
            type: "extension_ui_response",
          });
          return;
        }
      }
      throw new Error("the stand-in never echoed an answer");
    } finally {
      await rpc.close();
    }
  });
});
