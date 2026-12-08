package com.gius.rag;

import android.app.Activity;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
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

    // מסך הפתיחה — האייקון במרכז על רקע לבן, לפחות SPLASH_MIN_MS ועד שהמסך הראשון צויר: #view מלא, ובלי מציין הטעינה של הדף.
    // אות שלא מגיע — המסך יורד ממילא אחרי SPLASH_MAX_MS.
    private static final long SPLASH_MIN_MS = 1000;
    private static final long SPLASH_MAX_MS = 3000;
    private long splashAt = 0;
    private static final long SPLASH_POLL_MS = 100;
    private static final String SPLASH_READY_JS =
        "(function(){var v=document.getElementById('view');return !!v&&v.childElementCount>0&&!v.querySelector('.view-loading');})()";
    private boolean shellReady = false;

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
        splash.setKeepOnScreenCondition(new SplashScreen.KeepOnScreenCondition() {
            @Override public boolean shouldKeepOnScreen() {
                return !shellReady || android.os.SystemClock.uptimeMillis() - splashAt < SPLASH_MIN_MS;
            }
        });

        webView = new WebView(this);
        // הרקע של מסך הפתיחה גם מתחת לדף — בלי הבהוב בין השניים.
        webView.setBackgroundColor(Color.WHITE);
        // בלי רטט בלחיצה ארוכה — הרטט של בחירת טקסט ב-WebView אינו שייך לאפליקציה; הבחירה עצמה נשארת
        webView.setHapticFeedbackEnabled(false);
        setContentView(webView);
        webView.postDelayed(new Runnable() { @Override public void run() { shellReady = true; } }, SPLASH_MAX_MS);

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
        webView.loadUrl(appUrl());
    }

    private class ShellWebViewClient extends WebViewClient {

        // http/https נשארים תמיד ב-WebView — הדפדפן החיצוני הוא Chrome, שמסנני התוכן במכשירים חוסמים.
        // שאר הסכמות (tel:, mailto:, whatsapp:) אין להן מרנדר כאן, והן עוברות למערכת.
        @Override
        public boolean shouldOverrideUrlLoading(WebView wv, WebResourceRequest request) {
            return handleUrl(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView wv, String url) {
            return handleUrl(Uri.parse(url));
        }

        private boolean handleUrl(Uri uri) {
            String scheme = uri.getScheme();
            if (scheme == null) return false;
            if (scheme.equals("http") || scheme.equals("https")) return false;
            if (scheme.equals("intent")) return launchApp(uri);
            // «מסך דולק» — הדף מדליק ומכבה; חל כל עוד האפליקציה בחזית.
            if (scheme.equals("app-keep")) { ShellKit.keepSet(ShellActivity.this, "on".equals(uri.getSchemeSpecificPart())); return true; }
            // «השתקה בזמן לימוד» — הדף מדליק ומכבה; ההשתקה חלה רק כשהאפליקציה בחזית.
            if (scheme.equals("app-dnd")) { dndSet("on".equals(uri.getSchemeSpecificPart())); return true; }
            // רחש הדפדוף — כצליל מערכת ולא כמדיה: נשמע גם כש«נא לא להפריע» חוסם מדיה (flipPlay).
            if (scheme.equals("app-flip")) { flipPlay(); return true; }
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

        // רק חבילה שמוצהרת ב-android.launch נפתחת — דף שנפרץ אינו מפעיל כל אפליקציה שבמכשיר.
        // אפליקציה שאינה מותקנת — הדף שלה בחנות.
        private boolean launchApp(Uri uri) {
            String pkg;
            try {
                pkg = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).getPackage();
            } catch (java.net.URISyntaxException e) {
                return true;
            }
            if (pkg == null || !java.util.Arrays.asList(LAUNCH).contains(pkg)) return true;
            // כניסת ההפעלה של החבילה עצמה — והחבילה מוצהרת ב-<queries>, אחרת מותקנת נראית חסרה.
            Intent go = getPackageManager().getLaunchIntentForPackage(pkg);
            try {
                startActivity(go != null ? go : new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)));
            } catch (ActivityNotFoundException e) {
                Toast.makeText(ShellActivity.this, "אין אפליקציה שיודעת לפתוח את הקישור", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        private final String[] LAUNCH = {  };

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
        // אנדרואיד 9 ומעלה — גם בלי חלון קופץ ובלי מסך מלא להתראה (SUPPRESSED_EFFECT_PEEK · FULL_SCREEN_INTENT).
        if (Build.VERSION.SDK_INT >= 28 && dndPolicyPrev == null) {
            try {
                NotificationManager.Policy p = nm.getNotificationPolicy();
                dndPolicyPrev = p;
                int fx = p.suppressedVisualEffects | NotificationManager.Policy.SUPPRESSED_EFFECT_PEEK
                    | NotificationManager.Policy.SUPPRESSED_EFFECT_FULL_SCREEN_INTENT;
                // רק המועדפים (אנשי קשר בכוכב) עוברים — שיחות והודעות; כל השאר ממתין במגש עד היציאה.
                // צלילי מערכת מותרים — כדי שרחש הדפדוף יישמע; המדיה — כמו שהמשתמש קבע.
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


    // רחש דפדוף — רעש קצר ומסונן, שנוצר פעם אחת ונשמע כצליל מערכת (USAGE_ASSISTANCE_SONIFICATION).
    private AudioTrack flipTrack = null;
    private void flipPlay() {
        if (Build.VERSION.SDK_INT < 23) return;
        try {
            if (flipTrack == null) {
                int rate = 22050, n = (int) (rate * 0.32);
                short[] pcm = new short[n];
                java.util.Random r = new java.util.Random(7);
                double lp = 0, hp = 0, prev = 0;
                for (int i = 0; i < n; i++) {
                    double x = (double) i / n, env = Math.sin(Math.PI * Math.min(1, x * 1.4)) * (1 - x * 0.6);
                    double w = (r.nextDouble() * 2 - 1) * (r.nextDouble() < 0.02 ? 1.8 : 1);
                    lp += 0.55 * (w - lp);
                    hp = 0.85 * (hp + lp - prev); prev = lp;
                    pcm[i] = (short) Math.max(-32767, Math.min(32767, hp * env * 9000));
                }
                flipTrack = new AudioTrack.Builder()
                    .setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(rate).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(n * 2).build();
                flipTrack.write(pcm, 0, n);
            }
            flipTrack.stop();
            flipTrack.reloadStaticData();
            flipTrack.play();
        } catch (Exception e) { flipTrack = null; }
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
            + "<p>" + offlineLine() + "<br>בדוק את החיבור ונסה שוב.</p>"
            + "<a href='" + appUrl() + "'>נסה שוב</a>"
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
