async function readBytes(file: File): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Gives every picture a key; two files get the same key only when their bytes are the same. The key is the SHA-256 of
 * the bytes. A page on plain http has no crypto.subtle, so there files of the same size are compared byte by byte.
 */
export function createPictureKeys(): (file: File) => Promise<string> {
  const seen: { file: File; key: string }[] = [];
  let comparing: Promise<unknown> = Promise.resolve();

  const compare = async (file: File): Promise<string> => {
    const bytes = await readBytes(file);
    for (const other of seen) {
      if (other.file.size !== file.size) {
        continue;
      }
      // A file that can't be read any more matches nothing.
      const otherBytes = await readBytes(other.file).catch(() => null);
      if (otherBytes && bytes.every((byte, index) => byte === otherBytes[index])) {
        return other.key;
      }
    }
    const key = `file-${seen.length}`;
    seen.push({ file, key });
    return key;
  };

  return async (file) => {
    if (globalThis.crypto?.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', await readBytes(file));
      return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    // One at a time, so that two equal files can't both be new.
    const result = comparing.then(() => compare(file));
    comparing = result.catch(() => undefined);
    return result;
  };
}
