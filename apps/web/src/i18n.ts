import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import he from './i18n/he.json';
import en from './i18n/en.json';

const saved = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
const asked = new URLSearchParams(location.search).get('lang') ?? saved; // ?lang= wins, then the visitor's saved choice
const lang = asked === 'en' ? 'en' : 'he';
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';

void i18next.use(initReactI18next).init({ lng: lang, fallbackLng: 'he', resources: { he: { translation: he }, en: { translation: en } }, interpolation: { escapeValue: false } });
export default i18next;
