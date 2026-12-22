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
  const u = new URL(location.href); // a ?theme= in the URL would win over the choice on the next load
  if (u.searchParams.has('theme')) { u.searchParams.set('theme', next); history.replaceState(history.state, '', u); }
  try { localStorage.setItem('theme', next); } catch { /* private mode: the choice just lasts this visit */ }
  return next;
}
