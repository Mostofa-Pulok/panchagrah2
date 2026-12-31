/**
 * Sanitizes a string for safe PDF/file saving across desktop & mobile browsers.
 */
export function sanitizePrintFilename(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Temporarily sets document.title so browser "Save as PDF" defaults to a
 * document-related filename, triggers window.print(), and restores the title.
 */
export function printWithFilename(filename: string, delayMs = 60): void {
  const originalTitle = document.title;
  const safeName = sanitizePrintFilename(filename);
  if (safeName) {
    document.title = safeName;
  }

  let restored = false;
  const restoreTitle = () => {
    if (restored) return;
    restored = true;
    document.title = originalTitle;
    window.removeEventListener('afterprint', restoreTitle);
  };
  window.addEventListener('afterprint', restoreTitle);

  window.setTimeout(() => {
    window.print();
    // Fallback restore in case a mobile browser skips afterprint
    window.setTimeout(restoreTitle, 1500);
  }, delayMs);
}
