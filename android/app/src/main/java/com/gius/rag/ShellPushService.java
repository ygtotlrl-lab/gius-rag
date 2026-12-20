package com.gius.rag;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

// tools/java/ShellPushService.java.in — ההתראה שהשער (sh-gate) שלח: הודעת נתונים — title · body · tag.
// נבנית כאן ולא בידי המערכת — כך הסמל, הצבע והערוץ אחידים, גם כשהאפליקציה סגורה.
// תג — התראה חדשה באותו נושא מחליפה את הקודמת (למשל שינוי שיבוץ של אותו תלמיד); בלי תג — התראה חדשה.
public class ShellPushService extends FirebaseMessagingService {

    static final String CHANNEL = "alerts-v2";

    // ערוץ ההתראות — בעדיפות גבוהה (קופצת על המסך), בצליל ברירת המחדל וברטט; מצב שקט ו«נא לא להפריע» — של הטלפון.
    // נוצר ברישום (MainActivity), כשהאפליקציה פתוחה, ובכל התראה שמגיעה: התראה שהמערכת מציגה כשהאפליקציה סגורה — בערוץ שבשליחה,
    // וערוץ שעוד לא נוצר — נופל לערוץ שקט, בלי קפיצה. הגדרות של ערוץ קיים אינן משתנות מהקוד: שינוי בהן — ערוץ בשם חדש, והקודם נמחק.
    static void channel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "התראות", NotificationManager.IMPORTANCE_HIGH);
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
        nm.deleteNotificationChannel("alerts");
    }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String title = d.get("title"), body = d.get("body"), tag = d.get("tag"), url = d.get("url");
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (nm == null) return;
        channel(this);
        // לחיצה — האפליקציה עולה לחזית כפי שהיא, בלי לטעון את הדף מחדש; והתראה שנושאת מקום (url = ?go=…) — אליו (ShellActivity.onNewIntent)
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open == null) open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        if (url != null && !url.isEmpty()) open.putExtra("url", url);
        int id = (int) (System.currentTimeMillis() & 0x7fffffff);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        // מזהה לכל התראה — אחרת FLAG_UPDATE_CURRENT היה מחליף את המקום גם בהתראות הקודמות
        PendingIntent pi = PendingIntent.getActivity(this, id, open, flags);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        // מראה אחד עם ההתראה שהמערכת מציגה כשהאפליקציה סגורה (ברירות המחדל שבמניפסט): הסמל הקטן וצבע האפליקציה, בלי סמל גדול —
        // אותה התראה בחזית וברקע, ובכל האפליקציות
        b.setSmallIcon(R.drawable.ic_stat)
         .setColor(Color.parseColor("#0B55A6"))
         .setContentTitle(title == null ? "" : title)
         .setContentText(body == null ? "" : body)
         .setStyle(new Notification.BigTextStyle().bigText(body == null ? "" : body))
         .setAutoCancel(true)
         .setContentIntent(pi);
        if (tag == null || tag.isEmpty()) nm.notify(id, b.build());
        else nm.notify(tag, 1, b.build());
    }

    // אסימון חדש — הדף רושם אותו בכניסה הבאה (pushRefresh), על שם המשתמש שנכנס
    @Override
    public void onNewToken(String token) { }
}
