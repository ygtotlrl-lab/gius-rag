package com.gius.rag;

// tools/java/ShellKit.java.in — מה שכל המעטפות חולקות: גודל הטקסט, משיכה לרענון, הורדות, מיקום, וידאו במסך מלא והעדכון מתוך האפליקציה.
// הקובץ זהה בשבע האפליקציות ובמעטפות האתרים (site-wrappers, src/com/mmf/wrap/ShellKit.java) — חוץ משורת החבילה.
// נבנה גם מול android-23 של מעטפות האתרים: מה שנוסף אחרי 23 — בקבועים ובהשתקפות.

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.Manifest;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public final class ShellKit {
    private ShellKit() { }

    // ── גודל הטקסט ──
    // לפי הגדרת הגופן של הטלפון, בין 85% ל-130%: מי שמגדיל גופן מקבל טקסט גדול יותר, והפריסה אינה מתפרקת.
    public static void textZoom(Activity a, WebSettings s) {
        int z = Math.round(a.getResources().getConfiguration().fontScale * 100);
        s.setTextZoom(Math.max(85, Math.min(130, z)));
    }

    // ── משיכה לרענון ──
    // משיכה מטה כשהדף בראשו — ACTION רץ כשהמשיכה עוברת את הסף. אזור שגלול פנימה, תנועה לצד ושתי אצבעות אינם מפעילים.
    // באפליקציות שלנו ACTION מסנכרן ואינו טוען מחדש — טעינה הייתה מוחקת טופס שבאמצע מילוי; במעטפות האתרים — טעינה מחדש.
    public static final String PULL_SYNC =
        "window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'))";
    public static final String PULL_RELOAD = "location.reload()";

    public static String pullJs(String action, String color) {
        return "(function(){if(window.__shellPull)return;window.__shellPull=1;var y0=null,x0=0,d=0,ind=null,busy=0;"
            + "function up(t){for(;t&&t.nodeType===1;t=t.parentElement){if(t.scrollTop>0)return 1;}"
            + "var e=document.scrollingElement||document.documentElement;"
            + "return (e&&e.scrollTop>0)||window.scrollY>0||(window.visualViewport&&visualViewport.pageTop>1);}"
            + "function mk(){ind=document.createElement('div');ind.setAttribute('aria-hidden','true');"
            + "ind.style.cssText='position:fixed;top:0;left:50%;width:40px;height:40px;margin-left:-20px;border-radius:50%;"
            + "background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25);z-index:2147483647;pointer-events:none;opacity:0;transform:translateY(-48px)';"
            + "ind.innerHTML='<svg viewBox=\"0 0 24 24\" width=\"24\" height=\"24\" style=\"display:block;margin:8px\" fill=\"none\" stroke=\""
            + color + "\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\">"
            + "<path d=\"M20 12a8 8 0 1 1-2.3-5.7\"/><path d=\"M20 4v4h-4\"/></svg>';"
            + "(document.body||document.documentElement).appendChild(ind);}"
            + "function show(p){if(!ind)mk();ind.style.transition='none';ind.style.opacity=Math.min(1,p/60);"
            + "ind.style.transform='translateY('+(Math.min(p,140)*0.6-48)+'px) rotate('+(p*2.5)+'deg)';}"
            + "function hide(){if(!ind)return;ind.style.transition='transform .25s,opacity .25s';ind.style.opacity=0;ind.style.transform='translateY(-48px)';}"
            + "addEventListener('touchstart',function(e){if(busy||e.touches.length!==1||up(e.target)){y0=null;return;}"
            + "y0=e.touches[0].clientY;x0=e.touches[0].clientX;d=0;},{passive:true});"
            + "addEventListener('touchmove',function(e){if(y0===null)return;if(e.touches.length!==1){y0=null;hide();return;}"
            + "var dy=e.touches[0].clientY-y0,dx=Math.abs(e.touches[0].clientX-x0);"
            + "if(dy<-4||(dx>10&&dx>dy)){y0=null;hide();return;}d=dy;if(d>8)show(d);},{passive:true});"
            + "addEventListener('touchend',function(){if(y0===null)return;y0=null;if(d<110){hide();return;}busy=1;show(110);"
            + "ind.style.transition='transform .7s linear';ind.style.transform='translateY(18px) rotate(720deg)';"
            + "try{" + action + "}catch(x){}setTimeout(function(){busy=0;hide();},900);},{passive:true});"
            + "addEventListener('touchcancel',function(){y0=null;hide();},{passive:true});})();";
    }

    // ── הורדות ──
    // קישור הורדה באתר נשמר בתיקיית ההורדות של הטלפון: קישור רגיל — במנהל ההורדות, עם העוגיות;
    // blob: ו-data: — הדף קורא את הקובץ, והמעטפת אוספת אותו בלי גשר JS (evaluateJavascript, עד חצי דקה).
    public static final int REQ_STORAGE = 7701, REQ_GEO = 7702;

    public static void download(final Activity a, final WebView w, String url, String ua, String cd, String mime, final String prefix) {
        final String name = URLUtil.guessFileName(url, cd, mime);
        if (url.startsWith("data:")) { saveData(a, url, name, prefix); return; }
        if (url.startsWith("blob:")) {
            w.evaluateJavascript("(function(){window.__shellDl=null;var x=new XMLHttpRequest();x.open('GET'," + js(url) + ",true);"
                + "x.responseType='blob';x.onload=function(){var r=new FileReader();r.onloadend=function(){window.__shellDl=r.result;};"
                + "r.readAsDataURL(x.response);};x.onerror=function(){window.__shellDl='error';};x.send();})()", null);
            pollBlob(a, w, name, prefix, 0);
            return;
        }
        if (!canWrite(a)) return;
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) r.addRequestHeader("Cookie", cookies);
            if (ua != null) r.addRequestHeader("User-Agent", ua);
            if (mime != null && !mime.isEmpty()) r.setMimeType(mime);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) a.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(a, "מוריד: " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) { Toast.makeText(a, "ההורדה נכשלה", Toast.LENGTH_LONG).show(); }
    }

    private static void pollBlob(final Activity a, final WebView w, final String name, final String prefix, final int n) {
        w.postDelayed(new Runnable() { @Override public void run() {
            w.evaluateJavascript("(function(){var d=window.__shellDl;if(d)window.__shellDl=null;return d;})()", new ValueCallback<String>() {
                @Override public void onReceiveValue(String v) {
                    String d = null;
                    try { if (v != null && !"null".equals(v)) d = new org.json.JSONArray("[" + v + "]").getString(0); } catch (Exception e) { }
                    if (d == null) { if (n < 150) pollBlob(a, w, name, prefix, n + 1); else Toast.makeText(a, "ההורדה נכשלה", Toast.LENGTH_LONG).show(); return; }
                    if ("error".equals(d)) { Toast.makeText(a, "ההורדה נכשלה", Toast.LENGTH_LONG).show(); return; }
                    saveData(a, d, name, prefix);
                }
            });
        } }, 200);
    }

    public static void saveData(Activity a, String dataUrl, String name, String prefix) {
        try {
            int comma = dataUrl.indexOf(',');
            String head = dataUrl.substring(5, comma);
            String mime = head.split(";")[0];
            if (mime.isEmpty()) mime = "application/octet-stream";
            byte[] bytes = head.contains(";base64")
                ? Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
                : java.net.URLDecoder.decode(dataUrl.substring(comma + 1), "UTF-8").getBytes("UTF-8");
            if (name == null || name.isEmpty() || name.endsWith(".bin")) {
                String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                name = prefix + "-" + System.currentTimeMillis() + (ext != null ? "." + ext : "");
            }
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put("_display_name", name);
                v.put("mime_type", mime);
                v.put("relative_path", Environment.DIRECTORY_DOWNLOADS);
                Uri u = a.getContentResolver().insert(Uri.parse("content://media/external/downloads"), v);
                OutputStream o = a.getContentResolver().openOutputStream(u);
                o.write(bytes); o.close();
            } else {
                if (!canWrite(a)) return;
                File d = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                d.mkdirs();
                FileOutputStream o = new FileOutputStream(new File(d, name));
                o.write(bytes); o.close();
            }
            Toast.makeText(a, "נשמר בהורדות: " + name, Toast.LENGTH_LONG).show();
        } catch (Exception e) { Toast.makeText(a, "שמירת הקובץ נכשלה", Toast.LENGTH_LONG).show(); }
    }

    // אנדרואיד 6–9 — כתיבה לתיקיית ההורדות דורשת הרשאה; בלעדיה — בקשה, והפעולה נעשית שוב אחרי האישור.
    private static boolean canWrite(Activity a) {
        if (Build.VERSION.SDK_INT < 23 || Build.VERSION.SDK_INT >= 29) return true;
        if (a.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) return true;
        a.requestPermissions(new String[]{ Manifest.permission.WRITE_EXTERNAL_STORAGE }, REQ_STORAGE);
        Toast.makeText(a, "אשר גישה לאחסון ונסה שוב", Toast.LENGTH_LONG).show();
        return false;
    }

    static String js(String s) { return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"; }

    // ── מיקום ──
    // דף שמבקש מיקום — אנדרואיד שואל את המשתמש, פעם אחת; בלי אישור — הדף מקבל סירוב.
    private static String geoOrigin;
    private static GeolocationPermissions.Callback geoCb;

    public static void geoPrompt(Activity a, String origin, GeolocationPermissions.Callback cb) {
        if (Build.VERSION.SDK_INT >= 23 && a.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            geoOrigin = origin; geoCb = cb;
            a.requestPermissions(new String[]{ Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, REQ_GEO);
        } else cb.invoke(origin, true, false);
    }

    // תשובת ההרשאה — true כשהייתה של ShellKit.
    public static boolean onPermission(int req, int[] g) {
        boolean ok = g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_GEO) { if (geoCb != null) geoCb.invoke(geoOrigin, ok, false); geoCb = null; geoOrigin = null; return true; }
        return req == REQ_STORAGE;
    }

    // ── וידאו במסך מלא ──
    // סרטון שנפתח למסך מלא — מעל הדף, בלי שורות המערכת, ומסתובב לרוחב; «חזור» יוצא ממנו.
    private static View fsView;
    private static WebChromeClient.CustomViewCallback fsCb;

    public static void fullscreenShow(Activity a, View web, View v, WebChromeClient.CustomViewCallback cb) {
        if (fsView != null) { cb.onCustomViewHidden(); return; }
        fsView = v; fsCb = cb;
        ((ViewGroup) a.getWindow().getDecorView()).addView(v, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setVisibility(View.GONE);
        a.getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
    }

    // true — יצאנו ממסך מלא (ו«חזור» נבלע).
    public static boolean fullscreenHide(Activity a, View web) {
        if (fsView == null) return false;
        ((ViewGroup) a.getWindow().getDecorView()).removeView(fsView); fsView = null;
        if (web != null) web.setVisibility(View.VISIBLE);
        a.getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        a.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        if (fsCb != null) { fsCb.onCustomViewHidden(); fsCb = null; }
        return true;
    }

    // ── מסך דולק ──
    // המסך אינו נכבה כל עוד האפליקציה בחזית — הדף מדליק ומכבה (app-keep:on / off), והבחירה נשמרת במכשיר.
    public static void keepSet(Activity a, boolean on) {
        a.getSharedPreferences("shell", Context.MODE_PRIVATE).edit().putBoolean("keep", on).apply();
        keepApply(a, false);
    }

    public static void keepApply(Activity a, boolean always) {
        boolean on = always || a.getSharedPreferences("shell", Context.MODE_PRIVATE).getBoolean("keep", false);
        if (on) a.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else a.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    // ── העדכון מתוך האפליקציה ──
    // כל APK מפורסם בענף apk שבריפו yoman-avoda — <BASE><החבילה>.apk, ולצידו <החבילה>.json: {"vc": <versionCode>, "apk": "<החבילה>.apk"}.
    // בדיקה בכל פתיחה ובכל חזרה לאפליקציה (לכל היותר פעם בדקה — שתי חזרות רצופות אינן שתי בדיקות); «אחר כך» — אותה גרסה אינה מוצעת שוב יממה.
    // ההתקנה — PackageInstaller של אנדרואיד: הטלפון מאשר בחלון שלו, ומתקין מעל הקיימת רק כשהחתימה זהה.
    public static final String BASE = "https://raw.githubusercontent.com/ygtotlrl-lab/yoman-avoda/apk/";
    private static final long EVERY_MS = 60L * 1000, SNOOZE_MS = 24L * 3600 * 1000;
    private static boolean busy = false;

    public static void checkUpdate(final Activity a) {
        final SharedPreferences p = a.getSharedPreferences("shell", Context.MODE_PRIVATE);
        final long now = System.currentTimeMillis();
        if (busy || now - p.getLong("upd_at", 0) < EVERY_MS) return;
        p.edit().putLong("upd_at", now).apply();
        new Thread(new Runnable() { @Override public void run() {
            try {
                org.json.JSONObject o = new org.json.JSONObject(new String(fetch(BASE + a.getPackageName() + ".json?t=" + now), "UTF-8"));
                final int vc = o.getInt("vc");
                final String apk = BASE + o.getString("apk");
                if (vc <= ownVc(a)) return;
                if (p.getInt("upd_skip_vc", 0) == vc && now - p.getLong("upd_skip_at", 0) < SNOOZE_MS) return;
                a.runOnUiThread(new Runnable() { @Override public void run() { offerWhenFree(a, vc, apk, 0); } });
            } catch (Throwable t) { }
        } }).start();
    }

    private static int ownVc(Context c) throws Exception {
        PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
        return pi.versionCode;
    }

    // החלון עולה רק כשהמסך פנוי: אחרי מסך הפתיחה וכשאין מעליו חלון אחר (בחירת חשבון, הרשאה) — חלון שעלה מתחתיהם נעלם מהעין;
    // בודקים כל שנייה, עד דקה, ואם לא התפנה — הבדיקה הבאה בחזרה לאפליקציה.
    private static void offerWhenFree(final Activity a, final int vc, final String apk, final int tries) {
        if (a.isFinishing() || tries > 60) return;
        if (tries < 3 || !a.hasWindowFocus()) {
            a.getWindow().getDecorView().postDelayed(new Runnable() { @Override public void run() { offerWhenFree(a, vc, apk, tries + 1); } }, 1000);
            return;
        }
        offer(a, vc, apk);
    }

    private static AlertDialog shown = null;
    private static void offer(final Activity a, final int vc, final String apk) {
        if (a.isFinishing() || (shown != null && shown.isShowing())) return;
        String label = String.valueOf(a.getApplicationInfo().loadLabel(a.getPackageManager()));
        shown = new AlertDialog.Builder(a)
            .setTitle("גרסה חדשה")
            .setMessage("יש גרסה חדשה של «" + label + "». להתקין עכשיו?\nהנתונים והכניסה נשארים.")
            .setPositiveButton("התקנה", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) { install(a, vc, apk); }
            })
            .setNegativeButton("אחר כך", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) {
                    a.getSharedPreferences("shell", Context.MODE_PRIVATE).edit()
                        .putInt("upd_skip_vc", vc).putLong("upd_skip_at", System.currentTimeMillis()).apply();
                }
            })
            // רק «התקנה» או «אחר כך» סוגרים — נגיעה מחוץ לחלון או «חזור» אינן מעלימות אותו
            .setCancelable(false)
            .show();
    }

    private static void install(final Activity a, final int vc, final String apk) {
        busy = true;
        Toast.makeText(a, "מוריד את הגרסה החדשה…", Toast.LENGTH_SHORT).show();
        final Context app = a.getApplicationContext();
        new Thread(new Runnable() { @Override public void run() {
            try {
                File f = new File(app.getCacheDir(), "update.apk");
                FileOutputStream fo = new FileOutputStream(f);
                fo.write(fetch(apk)); fo.close();
                // קובץ של חבילה אחרת או בגרסה ישנה — אינו מותקן.
                PackageInfo pi = app.getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
                if (pi == null || !app.getPackageName().equals(pi.packageName) || pi.versionCode < vc) throw new Exception("apk");
                commit(app, f);
            } catch (Throwable t) {
                busy = false;
                a.runOnUiThread(new Runnable() { @Override public void run() {
                    Toast.makeText(app, "ההורדה נכשלה — ננסה שוב מאוחר יותר", Toast.LENGTH_LONG).show();
                } });
            }
        } }).start();
    }

    private static void commit(final Context app, File f) throws Exception {
        PackageInstaller pi = app.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        int id = pi.createSession(sp);
        PackageInstaller.Session s = pi.openSession(id);
        InputStream in = new FileInputStream(f);
        OutputStream out = s.openWrite("app", 0, f.length());
        byte[] b = new byte[65536]; int n;
        while ((n = in.read(b)) > 0) out.write(b, 0, n);
        s.fsync(out); out.close(); in.close();

        final String act = app.getPackageName() + ".SHELL_UPDATE";
        BroadcastReceiver r = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent in) {
                int st = in.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
                if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent ui = (Intent) in.getParcelableExtra(Intent.EXTRA_INTENT);
                    if (ui != null) { ui.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(ui); }
                    return;
                }
                busy = false;
                try { c.unregisterReceiver(this); } catch (Exception e) { }
                if (st != PackageInstaller.STATUS_SUCCESS) Toast.makeText(c, "העדכון לא הותקן", Toast.LENGTH_LONG).show();
            }
        };
        IntentFilter flt = new IntentFilter(act);
        // אנדרואיד 13 ומעלה — מקלט פנימי בלבד (RECEIVER_NOT_EXPORTED = 4): ההודעה מגיעה מה-PendingIntent של האפליקציה עצמה.
        if (Build.VERSION.SDK_INT >= 33) {
            Context.class.getMethod("registerReceiver", BroadcastReceiver.class, IntentFilter.class, int.class).invoke(app, r, flt, 4);
        } else {
            app.registerReceiver(r, flt);
        }
        // אנדרואיד 12 ומעלה — FLAG_MUTABLE (0x02000000): המערכת ממלאת את התוצאה בכוונה.
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0);
        PendingIntent pend = PendingIntent.getBroadcast(app, id, new Intent(act).setPackage(app.getPackageName()), fl);
        s.commit(pend.getIntentSender());
        s.close();
    }

    private static byte[] fetch(String u) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(60000); c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
            InputStream in = c.getInputStream();
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] b = new byte[65536]; int n;
            while ((n = in.read(b)) > 0) bo.write(b, 0, n);
            in.close();
            return bo.toByteArray();
        } finally { c.disconnect(); }
    }
}
