import type { Audio } from "./engine";

/** Every Ogg page opens with this; Opus counts its time at 48 kHz. */
const PAGE_MARK = "OggS";
const POSITION_OFFSET = 6;
const POSITION_BYTES = 8;
const OPUS_RATE = 48_000;
/** `transcribe-audio.ts` cuts its MP3 to 32 kbit/s. */
const MP3_BYTES_PER_SECOND = 4000;

/**
 * How many seconds a recording lasts: an Ogg Opus one by the position its
 * last page names, anything else by its size as the script's MP3.
 */
export const secondsOf = ({ bytes }: Audio) => {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const page = view.lastIndexOf(PAGE_MARK);
  const position = page + POSITION_OFFSET;
  return page === -1 || position + POSITION_BYTES > view.length
    ? view.length / MP3_BYTES_PER_SECOND
    : Number(view.readBigUInt64LE(position)) / OPUS_RATE;
};
