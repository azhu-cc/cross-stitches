// Hand a file to the person: through Claude when the page runs there, otherwise an ordinary download.
let claudeDownloads;

export async function saveFile(name, data, type) {
  if (window.claude?.use) {
    claudeDownloads ??= window.claude.use('downloads').catch(() => null);
    const downloads = await claudeDownloads;
    if (!downloads) throw new Error('unavailable');
    await downloads.save({ filename: name, data });
    return;
  }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export const safeName = (s) => s.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'stitches';
