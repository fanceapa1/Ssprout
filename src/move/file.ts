import { exportFileName, exportState, parseGarden } from '../core/persistence';

/** The garden as the file that *Bring one back* reads. An unreadable one goes out as it is stored. */
export function gardenFile(raw: string, now: number): { name: string; text: string } {
  const read = parseGarden(raw, { now });
  return { name: exportFileName(now), text: read.ok ? exportState(read.value.state, now) : raw };
}

/** Offers the system's share sheet where asked for and possible (a home-screen app has no downloads), else a download. */
export async function saveFile({ name, text }: { name: string; text: string }, share: boolean): Promise<void> {
  if (share && typeof navigator.canShare === 'function') {
    const files = [new File([text], name, { type: 'application/json' })];
    if (navigator.canShare({ files })) {
      try {
        return await navigator.share({ files });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
