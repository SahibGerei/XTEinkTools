/**
 * File saving utility supporting File System Access API (creating XTEink subfolder)
 * with graceful fallback to direct browser file download inside iframes or non-Chromium browsers.
 */

export interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<{
    createWritable(): Promise<{
      write(data: Uint8Array | Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export async function pickSaveDirectory(): Promise<DirectoryHandleLike | null> {
  if (!isDirectoryPickerSupported()) return null;
  const fn = (window as unknown as { showDirectoryPicker: (opts?: { mode?: string }) => Promise<DirectoryHandleLike> }).showDirectoryPicker;
  return await fn({ mode: 'readwrite' });
}

export async function saveBytesToDestination(
  bytes: Uint8Array,
  desiredFileName: string,
  dirHandle: DirectoryHandleLike | null
): Promise<{ fileName: string; method: 'folder' | 'download' }> {
  if (dirHandle) {
    try {
      const targetDir =
        dirHandle.name.toLowerCase() === 'xteink'
          ? dirHandle
          : await dirHandle.getDirectoryHandle('XTEink', { create: true });

      const dotIdx = desiredFileName.lastIndexOf('.');
      const base = dotIdx >= 0 ? desiredFileName.slice(0, dotIdx) : desiredFileName;
      const ext = dotIdx >= 0 ? desiredFileName.slice(dotIdx) : '';

      let finalName = desiredFileName;
      let suffix = 2;
      // Avoid overwriting existing file in directory
      while (true) {
        try {
          await targetDir.getFileHandle(finalName, { create: false });
          finalName = `${base} (${suffix})${ext}`;
          suffix++;
        } catch {
          break;
        }
      }

      const fileHandle = await targetDir.getFileHandle(finalName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return { fileName: finalName, method: 'folder' };
    } catch {
      // Fallback to direct download if permission expired or restricted
    }
  }

  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = desiredFileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
  return { fileName: desiredFileName, method: 'download' };
}
