// sw.js — service worker של האפליקציה
importScripts('./app.config.js');
// מכאן נגזרת גרסת האפליקציה שבבאנר.
var CACHE_NAME = self.APP.id + '-v170';

var CORE = [
  './',
  './index.html',
  './app.config.js',
  './core/boot.js',
  './core/sw.js',
  './core/ui.css',
  './core/fonts/heebo-hebrew.woff2',
  './core/fonts/heebo-latin.woff2',
  './core/fonts/frank-ruhl-libre-hebrew.woff2',
  './core/fonts/frank-ruhl-libre-latin.woff2',
  './core/datepair.js',
  './core/chart.css',
  './app/style.css',
  './app/style.screens.css',
  './app/img/moshiach.svg',
  './core/util.js',
  './core/icons.js',
  './core/sync.js',
  './core/storage.js',
  './core/mirror.js',
  './core/log.js',
  './core/boot-run.js',
  './core/gauth.js',
  './core/push.js',
  './core/usage.js',
  './core/hebrew.js',
  './core/ui.js',
  './core/rich.js',
  './core/chart.js',
  './core/share.js',
  './app/constants.js',
  './app/state.js',
  './app/domain.js',
  './app/icons.js',
  './app/band.js',
  './app/cheer.js',
  './app/motion.js',
  './app/screens/cards.js',
  './app/screens/dash.js',
  './app/screens/plan.js',
  './app/screens/journal.js',
  './app/screens/settings.js',
  './app/screens/notes.js',
  './app/screens/screen.js',
  './app/screens/tasks.js',
  './core/snap.js',
  './app/main.js',
  './manifest.json',
  './icons/icon-192.1f60dd4b.png',
  './icons/badge-96.6904c8bf.png',
  './icons/icon-512.0556ed8b.png',
  './icons/icon-maskable-512.3099c262.png',
  './icons/splash.b6cd6b21.png',
];

// גרסה נעוצה במדויק ולא major צף — שחרור של הספק שובר את האפליקציה בלי שינוי קוד.
var CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.111.0/dist/umd/supabase.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];

importScripts('./core/sw.js');
