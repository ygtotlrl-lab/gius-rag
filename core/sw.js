// core/sw.js — ליבת ה-service worker
var SW_CFG = {
  prefix: self.APP.id + '-',
  cdnHosts: CDN_ASSETS.map(function (u) { return new URL(u).hostname; })
    .filter(function (h, i, a) { return a.indexOf(h) === i; }),
  scoped: true,
  navFallback: 'shell',
  navIgnoreSearch: true,
  subStrategy: 'cache-first',
  subMiss: '504',
  offlineStatus: 200,
  skipWaiting: true,
  cdnTimeoutMs: 10000
};

// ה-worker סקריפט קלאסי ואינו מייבא מודול — ולכן בריחה משלו, באותם חמישה תווים.
function swEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
var SW_OFFLINE_HTML =
  '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta name="color-scheme" content="light dark">' +
  '<title>אין חיבור — ' + swEsc(self.APP.name) + '</title><style>' +
  'html,body{margin:0;height:100%}' +
  'body{display:flex;align-items:center;justify-content:center;padding:24px;' +
  'font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;' +
  'background:' + swEsc(self.APP.offline.light.bg) + ';color:' + swEsc(self.APP.offline.light.ink) + '}' +
  '@media (prefers-color-scheme:dark){body{background:' + swEsc(self.APP.offline.dark.bg) +
  ';color:' + swEsc(self.APP.offline.dark.ink) + '}}' +
  '.box{max-width:340px;text-align:center}' +
  '.mark{display:inline-block;width:44px;height:44px;margin-bottom:10px}' +
  'h1{font-size:1.15rem;margin:0 0 10px}' +
  'p{font-size:.92rem;line-height:1.6;margin:0 0 20px}' +
  'a{display:inline-block;color:inherit;border:1.5px solid currentColor;border-radius:22px;' +
  'padding:10px 26px;font-weight:700;text-decoration:none}' +
  '</style></head><body><div class="box">' +
  // הסמל — אייקון קווי של «אין רשת», אחד לכולן: העובד אינו טוען את סט האייקונים של האפליקציה.
  '<svg class="mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.8M19 12.9a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 10.7 5"/><circle cx="12" cy="19.5" r=".8" fill="currentColor"/></svg>' +
  '<h1>' + swEsc(self.APP.name) + ' — אין חיבור לאינטרנט</h1>' +
  '<p>האפליקציה עדיין לא נשמרה במלואה במכשיר.<br>' +
  'יש להתחבר לרשת פעם אחת, ומאז היא תיפתח גם בלי חיבור.</p>' +
  '<a href="./">ניסיון נוסף</a>' +
  '</div></body></html>';

var SW_SCOPE = new URL('./', self.location);
var SW_ROOT = SW_SCOPE.href;
var SW_SHELL = new URL('./index.html', self.location).href;

// תשובה מנתיב עמוק היא 404 של המארח — שמירתה כקליפה מרעילה את המטמון.
var SW_SHELL_PATHS = [SW_SCOPE.pathname, SW_SCOPE.pathname + 'index.html'];

// אין לאחד את שתי המפות: ignoreSearch מתעלם מה-query, וב-PostgREST הפילטרים יושבים שם —
// חיפוש כללי איתו מתאים בקשת כניסה של משתמש אחד לתשובה של אחר. ניווט בלבד רשאי להשתמש ב-SW_NAV_OPTS.
var SW_NAV_OPTS = { ignoreVary: true, ignoreSearch: true };
var SW_SUB_OPTS = { ignoreVary: true };

function swSkip(url) {
  if (url.indexOf('http') !== 0) return true;
  if (url.indexOf('.supabase.co') !== -1) return true;
  return false;
}

function swIsCdn(u) {
  return CDN_ASSETS.indexOf(u.href) !== -1 || SW_CFG.cdnHosts.indexOf(u.hostname) !== -1;
}

function swInScope(u) {
  return u.origin === SW_SCOPE.origin && u.pathname.indexOf(SW_SCOPE.pathname) === 0;
}

var SW_CORE_URLS = CORE.map(function (x) { return new URL(x, self.location).href; });
function swInCore(u) {
  return SW_CORE_URLS.indexOf(u.origin + u.pathname) !== -1;
}

function swIsShellPath(u) {
  return SW_SHELL_PATHS.indexOf(u.pathname) !== -1;
}

// HTML אמיתי עם Content-Type מפורש, בצבעי התצורה בבהיר ובכהה — מחרוזת 'Offline' נראית כמסך שחור עם טקסט זעיר.
function swOfflinePage() {
  return new Response(SW_OFFLINE_HTML, {
    status: SW_CFG.offlineStatus,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

// לעולם לא HTML — HTML תחת כתובת של סקריפט או גיליון נקרא כקוד ונשבר בשקט.
// Response.error() הוא שגיאת הרשת האמיתית; 504 ריק הוא הווריאנט שנמדד ונשמר כידית.
function swSubMiss() {
  if (SW_CFG.subMiss === '504') return new Response('', { status: 504, statusText: 'Offline' });
  try { return Response.error(); }
  catch (e) { return new Response('', { status: 504, statusText: 'Offline' }); }
}

// המספר שבשם הקובץ הוא הצלע, ואייקון אייפון בצלע הקבועה של אפל; שם בלי טביעה אינו נבדק.
function swImgSize(url) {
  var m = /\/([a-z-]+?)(?:-(\d+))?\.[0-9a-f]{8}\.png$/.exec(new URL(url, self.location.href).pathname);
  if (!m) return 0;
  return m[2] ? Number(m[2]) : (m[1] === 'apple-touch-icon' ? 180 : 0);
}

// מסנן שהחליף אייקון בתמונה אחרת היה ננעל במטמון לנצח — תמונה שאינה בממדי ההצהרה אינה נכנסת.
function swPut(cache, key, res) {
  var want = swImgSize(typeof key === 'string' ? key : key.url);
  if (!want || typeof createImageBitmap !== 'function') return cache.put(key, res);
  return res.clone().blob().then(createImageBitmap).then(function (bmp) {
    var ok = bmp.width === want && bmp.height === want;
    if (bmp.close) bmp.close();
    if (!ok) throw new Error('image ' + bmp.width + 'x' + bmp.height + ' != ' + want);
    return cache.put(key, res);
  });
}

// שגיאה או תשובה אטומה שנשמרה מוגשת מהמטמון לנצח.
function swStore(key, res) {
  if (!res || !res.ok || res.status !== 200 || res.type === 'opaque') return;
  var clone = res.clone();
  caches.open(CACHE_NAME).then(function (cache) {
    return swPut(cache, key, clone);
  }).catch(function () {});
}

// ה-origin משותף, ו-caches.match() הגלובלי סורק את כל המטמונים, הישן ראשון — ומגיש אייקון של אפליקציה אחרת.
function swMatch(request, opts) {
  return caches.open(CACHE_NAME).then(function (cache) {
    return cache.match(request, opts);
  });
}

// לפי תוכן ולא לפי שם — קידומת שמשתנה משאירה מטמון שאיש אינו מוחק, ומטמון של אפליקציה אחרת נושא מפתח מחוץ ל-scope.
function swOwnsCache(name) {
  if (name === CACHE_NAME) return Promise.resolve(false);
  return caches.open(name).then(function (cache) {
    return cache.keys();
  }).then(function (reqs) {
    var mine = 0, u;
    for (var i = 0; i < reqs.length; i++) {
      try { u = new URL(reqs[i].url); } catch (e) { return false; }
      if (swInScope(u)) mine++;
      else if (!swIsCdn(u)) return false;
    }
    return mine > 0;
  });
}

function swShell() {
  return swMatch(SW_SHELL, SW_NAV_OPTS).then(function (hit) {
    return hit || swMatch(SW_ROOT, SW_NAV_OPTS);
  });
}

// mode:'cors' — תגובת no-cors היא opaque עם status 0, ו-cache.put דוחה אותה.
// פסק הזמן אינו קישוט: בקשת CDN תקועה משאירה את waitUntil של install תלוי לנצח.
function swFetchCors(url) {
  var opts = { mode: 'cors', credentials: 'omit' };
  if (typeof AbortController !== 'function' || !SW_CFG.cdnTimeoutMs) {
    return fetch(new Request(url, opts));
  }
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, SW_CFG.cdnTimeoutMs);
  opts.signal = ctrl.signal;
  return fetch(new Request(url, opts)).then(function (res) {
    clearTimeout(timer);
    return res;
  }, function (err) {
    clearTimeout(timer);
    throw err;
  });
}

function swFetchAsset(request, u) {
  return swIsCdn(u) ? swFetchCors(request.url) : fetch(request);
}

function swCachePut(cache, url, opts) {
  return fetch(url, opts).then(function (res) {
    if (!res || !res.ok) throw new Error('HTTP ' + (res ? res.status : '?'));
    if (res.type === 'opaque') throw new Error('opaque response');
    return swPut(cache, url, res);
  });
}

// install אינו רץ שוב לאותו CACHE_NAME, ונכס CDN שנכשל בו חסר במטמון עד הגרסה הבאה —
// לכן משלימים כאן את מה שחסר, ב-activate ובכל עליית SW; כשל בו שקט.
function ensureCdnCached() {
  return caches.open(CACHE_NAME).then(function (cache) {
    return Promise.all(CDN_ASSETS.map(function (url) {
      return cache.match(url, SW_SUB_OPTS).then(function (hit) {
        if (hit) return;
        return swFetchCors(url).then(function (res) {
          if (res && res.ok && res.type !== 'opaque') return swPut(cache, url, res);
        });
      }).catch(function () {});
    }));
  }).catch(function () {});
}
ensureCdnCached(); // קוד עליון — רץ פעם אחת בכל עליית SW

// ── התמונות של המסכים — ASSETS שב-sw.js של האפליקציה, ובלעדיו אין ──
// יורדות פעם אחת, ובגרסה חדשה עוברות מהמטמון הקודם בלי הורדה; אינן מעכבות את ההתקנה, ותמונה שהשתנתה מתרעננת ברקע כשהיא מוצגת.
var SW_ASSETS = (typeof ASSETS === 'undefined' ? [] : ASSETS).map(function (x) { return new URL(x, self.location).href; });

function swCarryAssets(cache) {
  if (!SW_ASSETS.length) return Promise.resolve();
  return caches.keys().then(function (names) {
    return Promise.all(names.map(function (name) {
      return swOwnsCache(name).then(function (own) { return own ? caches.open(name) : null; });
    }));
  }).then(function (olds) {
    return Promise.all(olds.filter(Boolean).map(function (old) {
      return Promise.all(SW_ASSETS.map(function (url) {
        return old.match(url, SW_SUB_OPTS).then(function (hit) { if (hit) return cache.put(url, hit); });
      }));
    }));
  }).catch(function () {});
}

// מה שחסר — אחרי ההפעלה, ופעם אחת בכל עליית SW, בפתיחת הדף: בזמן ההתקנה המטמון החדש עוד ריק, והכל היה יורד שוב.
var _swAssetsRun = null;
function ensureAssetsCached() {
  if (!SW_ASSETS.length) return Promise.resolve();
  if (!_swAssetsRun) _swAssetsRun = caches.open(CACHE_NAME).then(function (cache) {
    return Promise.all(SW_ASSETS.map(function (url) {
      return cache.match(url, SW_SUB_OPTS).then(function (hit) {
        if (!hit) return swCachePut(cache, url, {});
      }).catch(function () {});
    }));
  }).catch(function () {});
  return _swAssetsRun;
}

// ניווט מאותו מטמון כמו הקוד — דף מהרשת וקוד מהמטמון הם שתי גרסאות במסך אחד, ו-import של שם חסר עוצר את הדף.
// הקליפה אינה מתרעננת כאן; גרסה חדשה נכנסת רק בהתקנת worker חדש. בלי קליפה (כניסה ראשונה) — מהרשת.
// הקליפה — רק לנתיב הקליפה: דף אחר בתוך ה-scope (דף ציבורי) נטען מהרשת, ובלי רשת — דף האופליין, ולא האפליקציה.
function swNavigate(request, u) {
  if (!swIsShellPath(u)) return fetch(request).catch(function () { return swOfflinePage(); });
  return swShell().then(function (shell) {
    if (shell) return shell;
    return fetch(request).then(function (net) {
      if (net && net.ok && swIsShellPath(u)) swStore(SW_SHELL, net);
      return net;
    }).catch(function () {
      return swNavOffline(request);
    });
  });
}

// שני הערכים של navFallback מסתיימים בדף האופליין ולעולם לא ב-undefined —
// respondWith על Promise<undefined> זורק TypeError.
function swNavOffline(request) {
  var first = SW_CFG.navFallback === 'shell'
    ? swShell()
    : swMatch(request, SW_CFG.navIgnoreSearch ? SW_NAV_OPTS : SW_SUB_OPTS)
        .then(function (hit) { return hit || swShell(); });
  return first.then(function (hit) { return hit || swOfflinePage(); });
}

function swNetworkFirst(request) {
  return fetch(request).then(function (res) {
    swStore(request, res);
    return res;
  }).catch(function () {
    return swMatch(request, SW_SUB_OPTS).then(function (hit) {
      return hit || swSubMiss();
    });
  });
}

// מטמון-קודם ורענון ברקע — תת-משאב נענה מהמכשיר גם ברשת איטית, והרענון ברקע מביא את הגרסה הבאה בלי להמתין לה.
// קובץ מהקליפה אינו מתרענן ברקע — קוד חדש במטמון הישן פוגש בטעינה הבאה את הדף הישן.
function swCacheFirst(request, u) {
  return caches.open(CACHE_NAME).then(function (cache) {
    return cache.match(request, SW_SUB_OPTS).then(function (hit) {
      if (hit) { if (!swInCore(u)) swRevalidate(request, u); return hit; }
      return swFetchAsset(request, u).then(function (res) {
        swStore(request, res);
        return res;
      }).catch(function () { return swSubMiss(); });
    });
  });
}

// ── מה שנצפה נשמר — KEEP שב-sw.js של האפליקציה (תבנית לנתיב), ובלעדיו אין ──
// קובץ כבד מחוץ ל-scope (עמוד סרוק): נענה מהמכשיר, ונשמר בפעם הראשונה שהוא נטען — במטמון משלו, שאינו נושא גרסה ועדכון אינו מוחק אותו.
// ואינו מתרענן: עמוד שתוקן — בשם חדש; ומה שהתבנית אינה כוללת עוד — יורד בהפעלת הגרסה.
var SW_KEEP = typeof KEEP === 'undefined' ? null : KEEP;
var SW_KEEP_NAME = 'keep-' + self.APP.id;
function swKeep(request) {
  return caches.open(SW_KEEP_NAME).then(function (cache) {
    return cache.match(request.url, SW_SUB_OPTS).then(function (hit) {
      return hit || fetch(request).then(function (res) {
        // מכסה שנגמרה — העמוד מוצג, ורק אינו נשמר
        if (res.status === 200 && res.type === 'basic') cache.put(request.url, res.clone()).catch(function (e) { console.warn('[sw] keep', e); });
        return res;
      });
    });
  }).catch(function () { return swSubMiss(); });
}

function swKeepPrune() {
  return SW_KEEP && caches.open(SW_KEEP_NAME).then(function (cache) {
    return cache.keys().then(function (reqs) {
      return Promise.all(reqs.map(function (r) { return SW_KEEP.test(new URL(r.url).pathname) || cache.delete(r); }));
    });
  });
}

function swRevalidate(request, u) {
  swFetchAsset(request, u).then(function (res) {
    swStore(request, res);
  }).catch(function () {});
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE_NAME).then(function (cache) {
    // כשל CDN בודד אינו מפיל את ההתקנה — ensureCdnCached משלים אותו.
    var jobs = CORE.map(function (url) {
      return swCachePut(cache, url, { cache: 'reload' })
        .catch(function () { return swCachePut(cache, url, {}); })
        .catch(function () {});
    }).concat(CDN_ASSETS.map(function (url) {
      return swFetchCors(url).then(function (res) {
        if (res && res.ok && res.type !== 'opaque') return swPut(cache, url, res);
      }).catch(function () {});
    }));
    return Promise.all(jobs.concat(swCarryAssets(cache)));
  }).catch(function () {}));
  // ההשתלטות מיידית — מסלול שמחכה ללחיצה מותיר מכשיר על קוד ישן; הבאנר אינו התנאי להשתלטות.
  if (SW_CFG.skipWaiting) self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(SW_SHELL, SW_NAV_OPTS);
    }).then(function (hit) {
      // אין למחוק מטמון ישן לפני שאומת שהקליפה נכנסה לחדש — מכשיר אופליין היה נשאר בלי קליפה.
      if (!hit) return;
      return caches.keys().then(function (names) {
        return Promise.all(names.map(function (name) {
          return swOwnsCache(name).then(function (own) {
            if (own) return caches.delete(name);
          });
        }));
      });
    }).catch(function () {})
      .then(function () { return ensureCdnCached(); })
      .then(function () { return self.clients.claim(); })
      .then(function () { ensureAssetsCached(); return swKeepPrune(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  if (swSkip(request.url)) return;

  var u;
  try { u = new URL(request.url); } catch (e) { return; }

  if (request.mode === 'navigate') {
    event.respondWith(swNavigate(request, u));
    event.waitUntil(ensureAssetsCached());
    return;
  }
  if (SW_KEEP && u.origin === SW_SCOPE.origin && SW_KEEP.test(u.pathname)) { event.respondWith(swKeep(request)); return; }
  // scoped — ידית שנמדדה: רק נכסי ה-scope וה-CDN; כל השאר עובר לדפדפן כפי שהוא.
  if (SW_CFG.scoped && !swIsCdn(u) && !swInScope(u)) return;

  event.respondWith(SW_CFG.subStrategy === 'cache-first'
    ? swCacheFirst(request, u)
    : swNetworkFirst(request));
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// ── התראות (Web Push) ──
// השער (sh-gate) שולח { title, body, url, tag }; הסמל — אייקון ה-192 שברשימת הקליפה, והתג מחליף התראה קודמת באותו נושא.
// הסמל בהתראה — האריח המלא (icon-192), והסמל הקטן בשורת המצב — הצללית (badge-96): הדפדפן צובע אותו לפי השקיפות.
function swPushIcon(re) {
  for (var i = 0; i < CORE.length; i++) if (re.test(CORE[i])) return new URL(CORE[i], self.location).href;
  return undefined;
}
self.addEventListener('push', function (event) {
  var m = {};
  try { m = event.data ? event.data.json() : {}; } catch (e) { m = { body: event.data ? event.data.text() : '' }; }
  var opt = { body: m.body || '', icon: swPushIcon(/icon-192/), badge: swPushIcon(/badge-96/), dir: 'rtl', lang: 'he', vibrate: [200, 100, 200], data: { url: m.url || '' } };
  if (m.tag) { opt.tag = m.tag; opt.renotify = true; }
  event.waitUntil(self.registration.showNotification(m.title || self.APP.name, opt));
});
// לחיצה — חלון פתוח של האפליקציה עולה לחזית ומקבל את היעד (go — לאן ההתראה מובילה), ובלעדיו נפתח חדש בכתובת ?go=…
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var scope = self.registration.scope;
  var url = new URL((event.notification.data && event.notification.data.url) || '', scope);
  var go = url.searchParams.get('go') || '';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(scope) !== 0 || !('focus' in c)) continue;
      if (go) c.postMessage({ type: 'shell-go', go: go });
      return c.focus();
    }
    return self.clients.openWindow(url.href);
  }));
});
