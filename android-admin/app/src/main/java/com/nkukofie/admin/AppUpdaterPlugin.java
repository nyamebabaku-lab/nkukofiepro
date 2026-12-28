package com.nkukofie.admin;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * Downloads a new Nkukɔ Fie Pro APK (from the GitHub release) and opens Android's installer.
 * The person still taps "Update" on Android's screen; records stay because the signing key is the same.
 * While the app is closed, Checker looks for a new build about every 30 minutes and shows a notification.
 * The whole file is left out of the Google Play build (see .github/workflows/android.yml).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final String FEED = "https://raw.githubusercontent.com/nyamebabaku-lab/nkukofiepro/updates/latest.json";

    @Override
    public void load() {
        PeriodicWorkRequest work = new PeriodicWorkRequest.Builder(Checker.class, 30, TimeUnit.MINUTES)
            .setInitialDelay(30, TimeUnit.MINUTES)
            .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build();
        WorkManager.getInstance(getContext()).enqueueUniquePeriodicWork("nkukofie-update-check", ExistingPeriodicWorkPolicy.KEEP, work);
    }

    /** Runs in the background: tells the person once about each new build. Tapping the notice opens the app, which installs it. */
    public static class Checker extends Worker {
        public Checker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

        @NonNull
        @Override
        public Result doWork() {
            Context ctx = getApplicationContext();
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(FEED).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(20000);
                c.setUseCaches(false);
                if (c.getResponseCode() != 200) return Result.success();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = in.read(buf)) > 0 && out.size() < 65536) out.write(buf, 0, n);
                }
                JSONObject feed = new JSONObject(out.toString("UTF-8"));
                int code = feed.optInt("code", 0);
                long mine = PackageInfoCompat.getLongVersionCode(ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0));
                SharedPreferences prefs = ctx.getSharedPreferences("nkukofie-updates", Context.MODE_PRIVATE);
                NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
                if (code <= mine || prefs.getInt("told", 0) >= code || !nm.areNotificationsEnabled()) return Result.success();
                if (Build.VERSION.SDK_INT >= 26) {
                    NotificationChannel ch = new NotificationChannel("updates", "App updates", NotificationManager.IMPORTANCE_HIGH);
                    ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
                }
                Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
                PendingIntent tap = PendingIntent.getActivity(ctx, 7, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                String notes = feed.optString("notes", "");
                String text = "Tap to install." + (notes.isEmpty() ? "" : " " + notes);
                nm.notify(7, new NotificationCompat.Builder(ctx, "updates")
                    .setSmallIcon(R.drawable.ic_stat_notify)
                    .setColor(0xFF1F3D2B)
                    .setContentTitle("New Nkukɔ Fie Pro version ready")
                    .setContentText(text)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(tap)
                    .build());
                prefs.edit().putInt("told", code).apply();
            } catch (Exception e) {
                return Result.success(); // offline or blocked: the next run tries again
            }
            return Result.success();
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(r);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) { call.reject("No download link"); return; }
        int code = call.getInt("code", 0);
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "update");
                dir.mkdirs();
                File apk = new File(dir, "NkukoFiePro-" + code + ".apk");
                // Already downloaded (the person tapped "Cancel" earlier): open the installer straight away.
                if (code > 0 && apk.exists()) { openInstaller(apk); call.resolve(); return; }
                for (File f : dir.listFiles()) f.delete();
                File part = new File(dir, "download.part");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new Exception("Download failed (" + c.getResponseCode() + ")");
                long total = c.getContentLengthLong();
                long done = 0;
                int lastPct = -1;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        int pct = total > 0 ? (int) (done * 100 / total) : -1;
                        if (pct != lastPct) { lastPct = pct; JSObject p = new JSObject(); p.put("percent", pct); p.put("bytes", done); notifyListeners("progress", p); }
                    }
                }
                if ((total > 0 && done != total) || !part.renameTo(apk)) throw new Exception("Download was cut off. Try again.");
                openInstaller(apk);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Download failed");
            }
        }).start();
    }

    private void openInstaller(File apk) {
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
    }
}
