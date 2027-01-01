package com.toris.storeupdate;

import android.app.Activity;
import android.app.Application;
import android.app.Dialog;
import android.content.ComponentName;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.install.model.UpdateAvailability;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** Process-local Play gate. No content, files, preferences or background polling. */
public final class TorisUpdateProvider extends ContentProvider
        implements Application.ActivityLifecycleCallbacks {
    private static final String PLAY = "com.android.vending";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<Activity, Dialog> resumed = new HashMap<>();
    private final Policy policy = new Policy();
    private String appId;
    private String launcher;
    private long installed;

    static final class Policy {
        private int generation;
        boolean blocked;
        boolean pending;
        boolean held;

        static boolean eligible(String id, String release, int flags, String installer) {
            return id.equals(release) && PLAY.equals(installer)
                    && !id.endsWith(".qa") && !id.endsWith(".debug") && !id.endsWith(".test")
                    && (flags & (ApplicationInfo.FLAG_DEBUGGABLE | ApplicationInfo.FLAG_TEST_ONLY)) == 0;
        }

        static boolean required(String id, long installed, String target, int available, int status) {
            // This gate opens the store listing even if Play disallows an in-app flow.
            return installed > 0 && available > installed && id.equals(target)
                    && (status == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                    || status == UpdateAvailability.UPDATE_AVAILABLE);
        }

        static String[] labels(String language) {
            switch (language) {
                case "ko": return new String[]{"계속하려면 업데이트해 주세요", "Google Play에서 업데이트", "다시 확인", "Google Play를 열 수 없어요. 다시 시도해 주세요."};
                case "ja": return new String[]{"続けるにはアップデートが必要です", "Google Play で更新", "再確認", "Google Play を開けません。もう一度お試しください。"};
                case "zh": return new String[]{"請更新後繼續", "前往 Google Play 更新", "重新檢查", "無法開啟 Google Play，請再試一次。"};
                case "es": return new String[]{"Actualiza para continuar", "Actualizar en Google Play", "Volver a comprobar", "No se pudo abrir Google Play. Inténtalo de nuevo."};
                case "pt": return new String[]{"Atualize para continuar", "Atualizar no Google Play", "Verificar novamente", "Não foi possível abrir o Google Play. Tente novamente."};
                case "in":
                case "id": return new String[]{"Perbarui untuk melanjutkan", "Perbarui di Google Play", "Periksa lagi", "Google Play tidak dapat dibuka. Coba lagi."};
                default: return new String[]{"Update to continue", "Update on Google Play", "Check again", "Couldn’t open Google Play. Try again."};
            }
        }

        int begin() {
            pending = true;
            return ++generation;
        }

        void pause() {
            pending = false;
            generation++;
        }

        void hold(boolean active) {
            held = active;
            if (held) {
                pause();
                blocked = false;
            }
        }

        boolean finish(int request, boolean required) {
            if (!pending || request != generation) return false;
            pending = false;
            blocked = required;
            return true;
        }
    }

    @Override public boolean onCreate() {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        appId = context.getPackageName();
        try {
            Bundle config = pm.getProviderInfo(new ComponentName(context, getClass()),
                    PackageManager.GET_META_DATA).metaData;
            if (config == null || !Policy.eligible(appId,
                    config.getString("com.toris.storeupdate.RELEASE_PACKAGE"),
                    context.getApplicationInfo().flags, pm.getInstallerPackageName(appId))) return true;
            PackageInfo info = pm.getPackageInfo(appId, 0);
            installed = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            if (installed <= 0) return true;
            Intent launch = pm.getLaunchIntentForPackage(appId);
            if (launch != null && launch.getComponent() != null) {
                ActivityInfo entry = pm.getActivityInfo(launch.getComponent(), 0);
                launcher = entry.targetActivity == null ? entry.name : entry.targetActivity;
            }
            ((Application) context.getApplicationContext()).registerActivityLifecycleCallbacks(this);
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
            // Missing package or installer information cannot justify a gate.
        }
        return true;
    }

    private boolean isHost(Activity host) {
        if (!appId.equals(host.getPackageName())) return false;
        if (host.getClass().getName().equals(launcher)) return true;
        try {
            Bundle meta = host.getPackageManager().getActivityInfo(host.getComponentName(),
                    PackageManager.GET_META_DATA).metaData;
            return meta != null && meta.getBoolean("com.toris.storeupdate.HOST");
        } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
            return false;
        }
    }

    @Override public void onActivityResumed(Activity host) {
        if (!isHost(host) || host.isFinishing() || host.isDestroyed()) return;
        if (!resumed.containsKey(host)) resumed.put(host, null);
        // Restore a confirmed gate immediately while revalidating after Play or rotation.
        render();
        check();
    }

    @Override public void onActivityPaused(Activity host) {
        if (!resumed.containsKey(host)) return;
        Dialog dialog = resumed.remove(host);
        if (dialog != null) dialog.dismiss();
        if (resumed.isEmpty()) {
            policy.pause();
            main.removeCallbacksAndMessages(null);
        }
    }

    @Override public Bundle call(String method, String arg, Bundle extras) {
        // A ringing alarm must always remain dismissible, including on a foreground delivery.
        if (!"hold".equals(method) || android.os.Binder.getCallingUid() != android.os.Process.myUid()
                || Looper.myLooper() != Looper.getMainLooper()) return null;
        boolean active = "1".equals(arg);
        if (policy.held != active) {
            policy.hold(active);
            main.removeCallbacksAndMessages(null);
            render();
            check();
        }
        return null;
    }

    private void check() {
        if (policy.held || policy.pending || resumed.isEmpty()) return;
        int request = policy.begin();
        main.postDelayed(() -> complete(request, false), 10000);
        try {
            AppUpdateManagerFactory.create(getContext().getApplicationContext())
                    .getAppUpdateInfo().addOnCompleteListener(task -> {
                        boolean required = false;
                        try {
                            if (task.isSuccessful()) {
                                AppUpdateInfo info = task.getResult();
                                required = Policy.required(appId, installed, info.packageName(),
                                        info.availableVersionCode(), info.updateAvailability());
                            }
                        } catch (RuntimeException ignored) {
                            // A malformed reply is not evidence of an installable update.
                        }
                        complete(request, required);
                    });
        } catch (RuntimeException unavailable) {
            complete(request, false);
        }
    }

    private void complete(int request, boolean required) {
        if (!policy.finish(request, required)) return;
        main.removeCallbacksAndMessages(null);
        render();
    }

    private void render() {
        for (Map.Entry<Activity, Dialog> entry : resumed.entrySet()) {
            Activity host = entry.getKey();
            Dialog current = entry.getValue();
            if (!policy.blocked || host.isFinishing() || host.isDestroyed()) {
                if (current != null) current.dismiss();
                entry.setValue(null);
            } else if (current == null) {
                Dialog dialog = gate(host);
                try {
                    dialog.show();
                    entry.setValue(dialog);
                } catch (WindowManager.BadTokenException ignored) {
                    // A closing window is no longer an eligible host.
                }
            }
        }
    }

    private Dialog gate(Activity host) {
        Locale locale = host.getResources().getConfiguration().locale;
        String[] copy = Policy.labels(locale.getLanguage());
        Dialog dialog = new Dialog(host, android.R.style.Theme_Material_Dialog_NoActionBar);
        dialog.setCancelable(false);
        dialog.setCanceledOnTouchOutside(false);
        dialog.setTitle(copy[0]);
        Context theme = dialog.getContext();
        float density = theme.getResources().getDisplayMetrics().density;
        int pad = Math.round(20 * density);
        GradientDrawable glass = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0xf034465c, 0xf516202e});
        glass.setCornerRadius(pad);
        glass.setStroke(Math.max(1, Math.round(density)), 0x99ffffff);
        dialog.getWindow().setBackgroundDrawable(glass);
        dialog.getWindow().setDimAmount(0.68f);
        ScrollView scroll = new ScrollView(theme);
        LinearLayout panel = new LinearLayout(theme);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(pad, pad, pad, pad);
        TextView message = new TextView(theme);
        message.setText(copy[0]);
        message.setTextColor(Color.WHITE);
        message.setTextSize(20);
        message.setPadding(0, 0, 0, pad);
        message.setAccessibilityLiveRegion(TextView.ACCESSIBILITY_LIVE_REGION_POLITE);
        panel.addView(message);
        Button update = new Button(theme);
        Button retry = new Button(theme);
        for (Button button : new Button[]{update, retry}) {
            button.setAllCaps(false);
            button.setSingleLine(false);
            button.setTextColor(Color.WHITE);
            button.setBackgroundTintList(ColorStateList.valueOf(button == update ? 0xff165595 : 0xff34465c));
            button.setMinimumHeight(Math.round(56 * density));
            panel.addView(button);
        }
        update.setText(copy[1]);
        retry.setText(copy[2]);
        update.setOnClickListener(v -> {
            if (!open(host, "market://details?id=", PLAY)
                    && !open(host, "https://play.google.com/store/apps/details?id=", null)) {
                message.setText(copy[3]);
            }
        });
        retry.setOnClickListener(v -> {
            message.setText(copy[0]);
            message.announceForAccessibility(copy[2]);
            check();
        });
        scroll.addView(panel);
        dialog.setContentView(scroll);
        return dialog;
    }

    private boolean open(Activity host, String base, String store) {
        try {
            host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(base + Uri.encode(appId)))
                    .setPackage(store));
            return true;
        } catch (RuntimeException unavailable) {
            return false;
        }
    }

    @Override public void onActivityDestroyed(Activity host) { onActivityPaused(host); }
    @Override public void onActivityCreated(Activity host, Bundle state) {}
    @Override public void onActivityStarted(Activity host) {}
    @Override public void onActivityStopped(Activity host) {}
    @Override public void onActivitySaveInstanceState(Activity host, Bundle state) {}
    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) { return null; }
    @Override public String getType(Uri uri) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { return 0; }
}
