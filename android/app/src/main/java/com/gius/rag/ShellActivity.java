package com.gius.rag;

import android.app.Activity;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.SoundPool;
import android.provider.Settings;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;
import android.content.ClipData;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import java.io.File;

// tools/java/ShellActivity.java.in — מעטפת ה-WebView, הליבה המשותפת
public abstract class ShellActivity extends Activity {

    private static final int FILE_CHOOSER_REQUEST = 1001;

    protected abstract String appUrl();

    // המשפט המלא ולא שם האפליקציה בלבד — הפועל מתאים למין השם (הצליחה / הצליח).
    protected abstract String offlineLine();

    // צבע כפתור הניסיון החוזר בדף האופליין, כערך hex של CSS.
    protected abstract String accentColor();

    // ריק בכוונה — נדרס רק כשיש גשר מוצהר.
    protected void installBridge() { }

    // גשר ההתראות — ריק בכוונה, נדרס רק באפליקציה שמצהירה android.push.
    protected void installPush() { }

    // גשר הכניסה עם Google — ריק בכוונה, נדרס רק באפליקציה שמצהירה android.google.
    protected void installGoogle() { }

    // נקרא בכל ניווט, בתחילתו ובסופו; ריק בכוונה כברירת מחדל.
    protected void onShellNavigation(String url) { }

    protected WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    // התמונה שהמצלמה כותבת — כשהבורר נפתח למצלמה; בלי מצלמה — null.
    private Uri cameraUri;
    // נדלק כשדף אמיתי כלשהו צויר — כך שגיאה מאוחרת אינה מוחקת אפליקציה חיה.
    private boolean loadedOnce = false;

    // מסך הפתיחה — שלנו, ולא של המערכת: מאנדרואיד 12 המערכת מציגה את הסמל רק בחלק מהפתיחות, ובשאר — לבן ריק. שלה יורד מיד עם
    // הציור הראשון, ובאותו מקום ובאותו גודל עומד שלנו: הסמל במרכז על רקע לבן, SPLASH_MIN_MS בכל פתיחה, היציאה בכללם, ועד שהמסך הראשון מוכן: #view מלא, ובלי מציין הטעינה של הדף —
    // לא בתוכו ולא מעליו (view-boot, שיורד כשהגופן והתמונות מוכנים). אות שלא מגיע — המסך יורד ממילא אחרי SPLASH_MAX_MS.
    // ביציאה, בשני שלבים: הסמל נמוג אל הלבן (SPLASH_LOGO_MS), ורק אז הלבן נמוג אל האפליקציה (SPLASH_OUT_MS).
    private static final long SPLASH_MIN_MS = 1000;
    private static final long SPLASH_LOGO_MS = 220;
    private static final long SPLASH_OUT_MS = 160;
    private static final long SPLASH_MAX_MS = 3000;
    private long splashAt = 0;
    private static final long SPLASH_POLL_MS = 100;
    private static final String SPLASH_READY_JS =
        "(function(){var v=document.getElementById('view');return !!v&&v.childElementCount>0&&!document.querySelector('.view-loading');})()";
    private boolean shellReady = false;
    private android.widget.FrameLayout splashView;
    private android.widget.ImageView splashIcon;

    private void splashShow() {
        splashView = new android.widget.FrameLayout(this);
        splashView.setBackgroundColor(Color.WHITE);
        splashView.setClickable(true);
        splashIcon = new android.widget.ImageView(this);
        splashIcon.setImageResource(getResources().getIdentifier("ic_splash", "drawable", getPackageName()));
        int side = Math.round(288 * getResources().getDisplayMetrics().density);
        splashView.addView(splashIcon, new android.widget.FrameLayout.LayoutParams(side, side, android.view.Gravity.CENTER));
        // מעל כל החלון, גם מתחת לשורות המערכת — כמו מסך הפתיחה של המערכת, כך שהסמל אינו קופץ ביניהם
        ((android.view.ViewGroup) getWindow().getDecorView()).addView(splashView, new android.view.ViewGroup.LayoutParams(-1, -1));
        splashWait();
    }

    private void splashWait() {
        if (splashView == null) return;
        long left = SPLASH_MIN_MS - SPLASH_LOGO_MS - SPLASH_OUT_MS - (android.os.SystemClock.uptimeMillis() - splashAt);
        if (!shellReady || left > 0) {
            splashView.postDelayed(new Runnable() { @Override public void run() { splashWait(); } }, Math.max(left, SPLASH_POLL_MS / 2));
            return;
        }
        final android.widget.FrameLayout v = splashView;
        splashView = null;
        splashIcon.animate().alpha(0f).setDuration(SPLASH_LOGO_MS);
        v.animate().alpha(0f).setStartDelay(SPLASH_LOGO_MS).setDuration(SPLASH_OUT_MS).withEndAction(new Runnable() {
            @Override public void run() { ((android.view.ViewGroup) v.getParent()).removeView(v); }
        });
    }

    private void splashPoll() {
        if (shellReady || webView == null) return;
        webView.evaluateJavascript(SPLASH_READY_JS, new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if ("true".equals(v)) shellReady = true;
                else webView.postDelayed(new Runnable() { @Override public void run() { splashPoll(); } }, SPLASH_POLL_MS);
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        splashAt = android.os.SystemClock.uptimeMillis();
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        splash.setOnExitAnimationListener(new SplashScreen.OnExitAnimationListener() {
            @Override public void onSplashScreenExit(final SplashScreenViewProvider p) { p.remove(); }
        });

        webView = new WebView(this);
        // הרקע של מסך הפתיחה גם מתחת לדף — בלי הבהוב בין השניים.
        webView.setBackgroundColor(Color.WHITE);
        // בלי רטט בלחיצה ארוכה — הרטט של בחירת טקסט ב-WebView אינו שייך לאפליקציה; הבחירה עצמה נשארת
        webView.setHapticFeedbackEnabled(false);
        setContentView(webView);
        splashShow();
        webView.postDelayed(new Runnable() { @Override public void run() { shellReady = true; } }, SPLASH_MAX_MS - SPLASH_LOGO_MS - SPLASH_OUT_MS);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // localStorage — supabase-js קורא ממנו בעלייה; האחסון של האפליקציה — IndexedDB
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        // האתר https בלבד — אין סיבה להתיר תוכן מעורב גורף.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        // אין צורך בגישת file:// או content:// — דבר אינו נטען מהדיסק.
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        ShellKit.textZoom(this, s);
        s.setGeolocationEnabled(true);

        webView.setWebViewClient(new ShellWebViewClient());

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView wv, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePathCallback != null) { filePathCallback.onReceiveValue(null); }
                filePathCallback = cb;
                cameraUri = null;
                // createIntent מתעלם מ-capture שבדף ופותח את הקבצים — ולכן דף שמבקש מצלמה לתמונה מקבל את המצלמה עצמה.
                if (params.isCaptureEnabled() && acceptsImage(params)) {
                    Intent cam = cameraIntent();
                    if (cam != null) {
                        try { startActivityForResult(cam, FILE_CHOOSER_REQUEST); return true; }
                        catch (Exception e) { cameraUri = null; }
                    }
                }
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
            // דף שמבקש מיקום — אנדרואיד שואל פעם אחת (ShellKit).
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback cb) {
                ShellKit.geoPrompt(ShellActivity.this, origin, cb);
            }
            // וידאו במסך מלא, עם סיבוב לרוחב (ShellKit).
            @Override
            public void onShowCustomView(android.view.View v, CustomViewCallback cb) { ShellKit.fullscreenShow(ShellActivity.this, webView, v, cb); }
            @Override
            public void onHideCustomView() { ShellKit.fullscreenHide(ShellActivity.this, webView); }
        });
        // קישור הורדה בדף — לתיקיית ההורדות (ShellKit).
        webView.setDownloadListener(new android.webkit.DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
                ShellKit.download(ShellActivity.this, webView, url, ua, cd, mime, "gr_");
            }
        });
        ShellKit.keepApply(this, false);

        installBridge();
        installPush();
        installGoogle();

        // תמיד טוענים את האתר — גם כשהמערכת סגרה את האפליקציה ברקע ובנתה אותה מחדש: restoreState אינו משחזר
        // את התצוגה, והחזרה מהרקע הייתה נפתחת על מסך לבן. האתר עצמו זוכר את המסך ואת הבחירה.
        // קישור לכתובת האפליקציה מאפליקציה אחרת — נפתח בדף שלו.
        // לחיצה על התראה — נפתח במקום שלה (?go=…, goTake בליבה).
        Uri link = getIntent().getData();
        String go = goOf(getIntent());
        webView.loadUrl(go != null ? appUrl() + "?go=" + go
            : link != null && link.toString().startsWith(appUrl()) ? link.toString() : appUrl());
    }

    // המקום שההתראה מובילה אליו (url = ?go=…) — רק בצורה שהשער מתיר; אחרת null
    private static String goOf(Intent i) {
        String u = i == null ? null : i.getStringExtra("url");
        return u != null && u.matches("\\?go=[\\w:.-]{1,80}") ? u.substring(4) : null;
    }

    // האפליקציה כבר פתוחה (singleTask): לחיצה על התראה — המקום בדף הפתוח (window.shellGo), ובלעדיו טעינה במקום;
    // וקישור לכתובת האפליקציה מאפליקציה אחרת — נפתח בדף שלו
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (webView == null) return;
        final String go = goOf(intent);
        Uri link = intent.getData();
        if (go != null) {
            webView.evaluateJavascript("window.shellGo ? (window.shellGo('" + go + "'), 1) : 0", new ValueCallback<String>() {
                @Override public void onReceiveValue(String r) { if (!"1".equals(r)) webView.loadUrl(appUrl() + "?go=" + go); }
            });
        } else if (link != null && link.toString().startsWith(appUrl())) webView.loadUrl(link.toString());
    }

    private class ShellWebViewClient extends WebViewClient {

        // האפליקציה עצמה נשארת ב-WebView, וגם הכניסה לחשבון — השרת שהיא עוברת בו ו-Google — כדי שתחזור לאפליקציה;
        // הפניה (redirect) ומסגרת פנימית — בהמשך מה שכבר נטען. כל אתר אחר נמסר לטלפון (ShellKit.openOutside).
        // שאר הסכמות (tel:, mailto:, whatsapp:) אין להן מרנדר כאן, והן עוברות למערכת.
        @Override
        public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest request) {
            return handleUrl(request.getUrl(), request.isForMainFrame() && !request.isRedirect());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView wv, String url) {
            return handleUrl(Uri.parse(url), true);
        }

        private boolean handleUrl(Uri uri, boolean leave) {
            String scheme = uri.getScheme();
            if (scheme == null) return false;
            if (scheme.equals("http") || scheme.equals("https")) {
                String host = uri.getHost();
                if (!leave || uri.toString().startsWith(appUrl()) || "bwlsogunthyqwklzkrrd.supabase.co".equals(host) || ShellKit.signIn(host)) return false;
                ShellKit.openOutside(ShellActivity.this, uri);
                return true;
            }
            if (scheme.equals("intent")) { ShellKit.openIntent(ShellActivity.this, uri.toString()); return true; }
            // «מסך דולק» — הדף מדליק ומכבה; חל כל עוד האפליקציה בחזית.
            if (scheme.equals("app-keep")) { ShellKit.keepSet(ShellActivity.this, "on".equals(uri.getSchemeSpecificPart())); return true; }
            // «השתקה בזמן לימוד» — הדף מדליק ומכבה; ההשתקה חלה רק כשהאפליקציה בחזית.
            if (scheme.equals("app-dnd")) { dndSet("on".equals(uri.getSchemeSpecificPart())); return true; }
            // צלילי הדף — כצליל מערכת ולא כמדיה: נשמעים גם כש«נא לא להפריע» חוסם מדיה (soundUri).
            if (scheme.equals("app-sound")) { soundUri(uri.getSchemeSpecificPart()); return true; }
            // «יציאה» סוגרת את האפליקציה רק מדף של האפליקציה עצמה — דף שנפרץ אינו סוגר אותה.
            if (scheme.equals("app-exit")) {
                String cur = webView != null ? webView.getUrl() : null;
                if (cur != null && cur.startsWith("https://ygtotlrl-lab.github.io/gius-rag/")) finish();
                return true;
            }
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                // אין FLAG_ACTIVITY_NEW_TASK מהקשר Activity חי — הקישור נפתח מעל המעטפת, וחזרה מחזירה אליה.
                startActivity(intent);
            } catch (ActivityNotFoundException e) {
                Toast.makeText(ShellActivity.this, "אין אפליקציה שיודעת לפתוח את הקישור", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        // המרנדר של ה-WebView נסגר (המערכת פינתה זיכרון כשהאפליקציה ברקע) — בלי זה החזרה נפתחת על מסך לבן;
        // בונים את המסך מחדש, והאתר נטען שוב.
        @Override
        public boolean onRenderProcessGone(WebView wv, android.webkit.RenderProcessGoneDetail detail) {
            if (wv == webView) {
                webView = null;
                wv.destroy();
                recreate();
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView wv, String url, android.graphics.Bitmap favicon) {
            onShellNavigation(url);
        }

        @Override
        public void onPageFinished(WebView wv, String url) {
            onShellNavigation(url);
            if (url != null && !url.startsWith("data:")) { loadedOnce = true; splashPoll(); }
            // משיכה מטה — סנכרון מיידי, רק בדפים של האפליקציה עצמה.
            if (url != null && url.startsWith(appUrl())) wv.evaluateJavascript(ShellKit.pullJs(ShellKit.PULL_SYNC, accentColor()), null);
            else shellReady = true;
        }

        @Override
        public void onReceivedError(WebView wv, WebResourceRequest request, WebResourceError error) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && request.isForMainFrame()) {
                showOfflinePage();
            }
        }

        @SuppressWarnings("deprecation")
        @Override
        public void onReceivedError(WebView wv, int errorCode, String description, String failingUrl) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) showOfflinePage();
        }
    }


    // רץ רק בהפעלה קרה בלי רשת ובלי מטמון ה-SW — אחרי טעינה ראשונה ה-SW עונה אופליין.
    // מוגש כ-text/html דרך loadDataWithBaseURL ולא כמחרוזת רגילה — גוף בלי סוג תוכן אינו הודעה למשתמש.
    // השתקת התראות בזמן לימוד — «נא לא להפריע» בעדיפות בלבד, כל עוד האפליקציה בחזית; ביציאה חוזר המצב שהיה.
    // ההרשאה ניתנת פעם אחת בהגדרות הטלפון, והבחירה נשמרת במכשיר.
    private int dndPrev = -1;
    // מדיניות «נא לא להפריע» שהייתה — בהשתקה גם ההתראות הקופצות מוסתרות, וביציאה חוזרת המדיניות שהייתה.
    private NotificationManager.Policy dndPolicyPrev = null;

    private boolean dndWanted() { return getSharedPreferences("shell", MODE_PRIVATE).getBoolean("dnd", false); }

    private NotificationManager dndNm() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        return nm != null && nm.isNotificationPolicyAccessGranted() ? nm : null;
    }

    private void dndSet(boolean on) {
        getSharedPreferences("shell", MODE_PRIVATE).edit().putBoolean("dnd", on).apply();
        if (!on) { dndRestore(); return; }
        if (dndNm() != null) { dndApply(); return; }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            startActivity(new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "לא נמצאה הגדרת «נא לא להפריע» בטלפון", Toast.LENGTH_SHORT).show();
        }
    }

    private void dndApply() {
        NotificationManager nm = dndNm();
        if (nm == null || !dndWanted()) return;
        if (dndPrev == -1) dndPrev = nm.getCurrentInterruptionFilter();
        // אנדרואיד 9 ומעלה — מדיניות משלנו, והקודמת חוזרת ביציאה · מה שעובר מופיע כרגיל, עם חלון קופץ:
        // ההשפעות החזותיות — של המשתמש, כמו שהיו.
        if (Build.VERSION.SDK_INT >= 28 && dndPolicyPrev == null) {
            try {
                NotificationManager.Policy p = nm.getNotificationPolicy();
                dndPolicyPrev = p;
                int fx = p.suppressedVisualEffects;
                // רק המועדפים (אנשי קשר בכוכב) עוברים — שיחות והודעות; כל השאר ממתין במגש עד היציאה.
                // צלילי מערכת מותרים — כדי שצלילי האפליקציה (app-sound) יישמעו; המדיה — כמו שהמשתמש קבע.
                int cats = p.priorityCategories | NotificationManager.Policy.PRIORITY_CATEGORY_CALLS
                    | NotificationManager.Policy.PRIORITY_CATEGORY_MESSAGES | NotificationManager.Policy.PRIORITY_CATEGORY_SYSTEM;
                cats &= ~NotificationManager.Policy.PRIORITY_CATEGORY_REPEAT_CALLERS;
                int star = NotificationManager.Policy.PRIORITY_SENDERS_STARRED;
                nm.setNotificationPolicy(Build.VERSION.SDK_INT >= 30
                    ? new NotificationManager.Policy(cats, star, star, fx, NotificationManager.Policy.CONVERSATION_SENDERS_NONE)
                    : new NotificationManager.Policy(cats, star, star, fx));
            } catch (Exception e) { dndPolicyPrev = null; }
        }
        nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
    }

    private void dndRestore() {
        NotificationManager nm = dndNm();
        if (nm == null || dndPrev == -1) return;
        nm.setInterruptionFilter(dndPrev);
        dndPrev = -1;
        if (dndPolicyPrev != null) {
            try { nm.setNotificationPolicy(dndPolicyPrev); } catch (Exception e) { }
            dndPolicyPrev = null;
        }
    }

    // ברקע הדף נעצר — הטיימרים והסנכרון אינם רצים, כדי שאנדרואיד לא יסמן את האפליקציה «מוגבלת» על שימוש ברקע;
    // ההתראות אינן תלויות בדף (ShellPushService). בחזרה לחזית הדף ממשיך, וה-visibilitychange מסנכרן מיד.
    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) { webView.resumeTimers(); webView.onResume(); }
        dndApply();
        ShellKit.keepApply(this, false);
        ShellKit.checkUpdate(this);
    }

    @Override
    protected void onPause() {
        dndRestore();
        if (webView != null) { webView.onPause(); webView.pauseTimers(); }
        super.onPause();
    }


    // צלילי הדף — קבצים מתוך app/ שבאתר, כצליל מערכת (USAGE_ASSISTANCE_SONIFICATION), כך שנשמעים גם כש«נא לא להפריע» חוסם מדיה.
    // המעטפת אינה יודעת אילו צלילים ומתי: הדף מצהיר בעלייה על כל הצלילים שלו (app-sound:set=<א>,<ב>) — כל אחד יורד פעם אחת,
    // נשמר במטמון לפי שמו ונטען מיד, כך שהצליל הראשון מוכן, ובלי רשת — מהמטמון; וקובץ שאינו ברשימה נמחק. צליל אחר — שם אחר, בלי APK.
    // ובכל צליל — app-sound:<שם>: טעון — מתנגן מיד, ובטעינה — מתנגן בסופה.
    private static final String SND_NAME = "[a-z0-9-]{1,40}\\.mp3";
    private SoundPool sndPool = null;
    private final java.util.HashMap<String, Integer> sndIds = new java.util.HashMap<String, Integer>();
    private final java.util.HashMap<Integer, String> sndPending = new java.util.HashMap<Integer, String>();
    private final java.util.HashSet<String> sndLoading = new java.util.HashSet<String>(), sndWant = new java.util.HashSet<String>();
    private void soundUri(String part) {
        if (Build.VERSION.SDK_INT < 23 || part == null) return;
        if (part.startsWith("set=")) { soundSet(part.substring(4)); return; }
        if (!part.matches(SND_NAME)) return;
        Integer id = sndIds.get(part);
        if (id != null) { sndPool.play(id, 1f, 1f, 1, 0, 1f); return; }
        sndWant.add(part);
        soundLoad(part);
    }
    // הרשימה המלאה: כל צליל שבה נטען, ומה שבמטמון ואינו בה — נמחק.
    private void soundSet(String list) {
        final java.util.HashSet<String> keep = new java.util.HashSet<String>();
        for (String n : list.split(",")) if (n.matches(SND_NAME)) keep.add(n);
        if (keep.isEmpty()) return;
        java.io.File[] old = getCacheDir().listFiles();
        if (old != null) for (java.io.File o : old) {
            String on = o.getName();
            if (on.startsWith("snd-") && !on.endsWith(".part") && !keep.contains(on.substring(4))) o.delete();
        }
        for (String n : keep) if (!sndIds.containsKey(n)) soundLoad(n);
    }
    private void soundLoad(final String name) {
        if (!sndLoading.add(name)) return;
        final java.io.File dir = getCacheDir(), f = new java.io.File(dir, "snd-" + name);
        new Thread(new Runnable() { @Override public void run() {
            try {
                if (!f.exists() || f.length() == 0) {
                    java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(new java.net.URL(appUrl()), "app/" + name).openConnection();
                    c.setConnectTimeout(15000); c.setReadTimeout(30000);
                    if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
                    java.io.File tmp = new java.io.File(dir, "snd-" + name + ".part");
                    java.io.InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(tmp);
                    byte[] b = new byte[16384]; int n;
                    while ((n = in.read(b)) > 0) out.write(b, 0, n);
                    out.close(); in.close(); c.disconnect();
                    if (!tmp.renameTo(f)) throw new Exception("rename");
                }
                runOnUiThread(new Runnable() { @Override public void run() {
                    if (sndPool == null) {
                        sndPool = new SoundPool.Builder().setMaxStreams(3)
                            .setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build();
                        sndPool.setOnLoadCompleteListener(new SoundPool.OnLoadCompleteListener() {
                            @Override public void onLoadComplete(SoundPool sp, int sid, int st) {
                                String nm = sndPending.remove(sid);
                                if (nm == null) return;
                                sndLoading.remove(nm);
                                if (st != 0) { sndWant.remove(nm); return; }
                                sndIds.put(nm, sid);
                                if (sndWant.remove(nm)) sp.play(sid, 1f, 1f, 1, 0, 1f);
                            }
                        });
                    }
                    sndPending.put(sndPool.load(f.getPath(), 1), name);
                } });
            } catch (Exception e) { runOnUiThread(new Runnable() { @Override public void run() { sndLoading.remove(name); sndWant.remove(name); } }); }
        } }).start();
    }
    protected void showOfflinePage() {
        shellReady = true;
        if (loadedOnce) return;
        String html =
            "<!doctype html><html lang='he' dir='rtl'><head>"
            + "<meta charset='utf-8'>"
            + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            + "<style>"
            + "body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;"
            + "justify-content:center;gap:18px;background:#f4f6f9;color:#0f172a;text-align:center;padding:24px;"
            + "font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif}"
            + "h1{font-size:20px;margin:0}p{margin:0;color:#475569;line-height:1.6}"
            + "a{background:" + accentColor() + ";color:#fff;text-decoration:none;padding:12px 28px;border-radius:10px;font-weight:700}"
            + "</style></head><body>"
            + "<h1>אין חיבור לאינטרנט</h1>"
            + "<p>" + offlineLine() + "<br>יש לבדוק את החיבור ולנסות שוב.</p>"
            + "<a href='" + appUrl() + "'>ניסיון נוסף</a>"
            + "</body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQUEST && filePathCallback != null) {
            // מהמצלמה — התמונה בקובץ שהוכן לה, ו-data ריק; ביטול — אין קובץ.
            Uri[] res = cameraUri != null
                ? (resultCode == RESULT_OK ? new Uri[]{ cameraUri } : null)
                : WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            filePathCallback.onReceiveValue(res);
            filePathCallback = null;
            cameraUri = null;
        }
    }

    // הדף מבקש תמונה — סוג ריק, או סוג שמתחיל ב-image.
    private static boolean acceptsImage(WebChromeClient.FileChooserParams params) {
        String[] types = params.getAcceptTypes();
        if (types == null || types.length == 0) return true;
        for (String t : types) if (t == null || t.isEmpty() || t.startsWith("image")) return true;
        return false;
    }

    // המצלמה כותבת לקובץ במטמון «shared» (שה-FileProvider חושף), והקודמים נמחקים — המטמון אינו גדל.
    // בלי הרשאת CAMERA: אפליקציית המצלמה מצלמת, והמעטפת רק מקבלת את הקובץ.
    private Intent cameraIntent() {
        try {
            File dir = new File(getCacheDir(), "shared");
            if (!dir.exists() && !dir.mkdirs()) return null;
            File[] old = dir.listFiles();
            if (old != null) for (File o : old) if (o.getName().startsWith("camera-")) o.delete();
            File f = new File(dir, "camera-" + System.currentTimeMillis() + ".jpg");
            cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", f);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            i.setClipData(ClipData.newRawUri("", cameraUri));
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return i;
        } catch (Exception e) {
            cameraUri = null;
            return null;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        ShellKit.onPermission(requestCode, grantResults);
    }

    @Override
    public void onBackPressed() {
        if (ShellKit.fullscreenHide(this, webView)) return;
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    protected void toastUi(final String msg) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                Toast.makeText(ShellActivity.this, msg, Toast.LENGTH_SHORT).show();
            }
        });
    }
}
