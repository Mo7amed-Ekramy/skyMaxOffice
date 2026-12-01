'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

const storageKey = 'office-theme';
const colorPreference = '(prefers-color-scheme: dark)';
const themeChange = 'office-theme-change';

function isDark() {
  const theme = document.documentElement.dataset.theme;
  return theme ? theme === 'dark' : window.matchMedia(colorPreference).matches;
}

function subscribe(callback: () => void) {
  const preference = window.matchMedia(colorPreference);
  const sync = (event: StorageEvent) => {
    if (event.key !== storageKey && event.key !== null) return;
    if (event.newValue === 'dark' || event.newValue === 'light') {
      document.documentElement.dataset.theme = event.newValue;
    } else {
      delete document.documentElement.dataset.theme;
    }
    callback();
  };
  preference.addEventListener('change', callback);
  window.addEventListener(themeChange, callback);
  window.addEventListener('storage', sync);
  return () => {
    preference.removeEventListener('change', callback);
    window.removeEventListener(themeChange, callback);
    window.removeEventListener('storage', sync);
  };
}

const serverTheme = () => false;

export default function ThemeToggle({ label }: { label: string }) {
  const dark = useSyncExternalStore(subscribe, isDark, serverTheme);
  function toggle() {
    const theme = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(storageKey, theme); } catch {}
    window.dispatchEvent(new Event(themeChange));
  }

  return <button type="button" className="icon-button theme-toggle" title={label} aria-label={label} aria-pressed={dark} onClick={toggle}>
    {dark ? <Sun size={17} /> : <Moon size={17} />}
  </button>;
}
