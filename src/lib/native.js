import { Capacitor } from '@capacitor/core';

// True inside the Android/iOS app, false in a normal browser.
export const isNative = Capacitor.isNativePlatform();

// In the app, external links (WhatsApp, websites, documents) open in the phone's own apps.
export function openExternal(url) {
  if (isNative) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}

export function installNativeLinkHandler() {
  if (!isNative) return;
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (a.target === '_blank' || /^(https?:|tel:|mailto:)/.test(href)) {
      if (href.startsWith('#')) return;
      e.preventDefault();
      window.location.href = a.href;
    }
  }, true);
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

// Saves a generated file in the app and opens the share sheet (save to Files, WhatsApp, Drive…).
export async function nativeSave(blob, filename) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const res = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: Directory.Cache });
  await Share.share({ title: filename, files: [res.uri], dialogTitle: filename });
}
