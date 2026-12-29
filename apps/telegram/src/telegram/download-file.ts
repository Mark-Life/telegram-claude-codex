/**
 * The bytes of a file `getFile` named. The URL holds the bot token, so no
 * error from here carries it or the cause that might.
 */
export const downloadTelegramFile = async (
  token: string,
  filePath: string | undefined
) => {
  if (filePath === undefined) {
    throw new Error("Telegram returned a file without file_path");
  }
  let status: number;
  try {
    const res = await fetch(
      `https://api.telegram.org/file/bot${token}/${filePath}`
    );
    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }
    ({ status } = res);
  } catch {
    throw new Error("Telegram file download failed");
  }
  throw new Error(`Telegram file download failed with ${status}`);
};
