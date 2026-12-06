// Theme (MASTER: light default, dark as a token set). `?theme=dark|light` wins, then the saved choice, then the system.
export function applyTheme() {
  const q = new URLSearchParams(location.search).get('theme');
  const saved = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
  const want = q === 'dark' || q === 'light' ? q : saved === 'dark' || saved === 'light' ? saved : 'light';
  document.documentElement.dataset.theme = want;
}
export function toggleTheme(): 'dark' | 'light' {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch { /* private mode: the choice just lasts this visit */ }
  return next;
}
