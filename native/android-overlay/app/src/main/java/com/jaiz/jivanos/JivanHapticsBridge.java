package com.jaiz.jivanos;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

/**
 * Synchronous Native Android Haptic Feedback bridge for JivanOS WebView.
 * Ensures touch, swipe, and tap haptics work reliably inside the Android APK
 * without Chromium WebView UserActivation restrictions on touchmove/touchend.
 */
public class JivanHapticsBridge {

    private final Context context;
    private final WebView webView;

    public JivanHapticsBridge(Context context, WebView webView) {
        this.context = context != null ? context.getApplicationContext() : null;
        this.webView = webView;
    }

    private Vibrator getVibrator() {
        if (context == null) return null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    Vibrator v = vm.getDefaultVibrator();
                    if (v != null && v.hasVibrator()) return v;
                }
            }
            @SuppressWarnings("deprecation")
            Vibrator legacy = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            if (legacy != null && legacy.hasVibrator()) return legacy;
        } catch (Throwable ignored) {
        }
        return null;
    }

    @JavascriptInterface
    public boolean isSupported() {
        return getVibrator() != null || webView != null;
    }

    @JavascriptInterface
    public boolean pulse(int durationMs, String kind) {
        final int safeMs = Math.max(8, Math.min(120, durationMs > 0 ? durationMs : 22));
        boolean didVibrate = false;

        try {
            Vibrator vibrator = getVibrator();
            if (vibrator != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    VibrationEffect effect = VibrationEffect.createOneShot(
                            safeMs,
                            VibrationEffect.DEFAULT_AMPLITUDE
                    );
                    VibrationAttributes attrs = new VibrationAttributes.Builder()
                            .setUsage(VibrationAttributes.USAGE_TOUCH)
                            .build();
                    vibrator.vibrate(effect, attrs);
                    didVibrate = true;
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    VibrationEffect effect = VibrationEffect.createOneShot(
                            safeMs,
                            VibrationEffect.DEFAULT_AMPLITUDE
                    );
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                    vibrator.vibrate(effect, attrs);
                    didVibrate = true;
                } else {
                    @SuppressWarnings("deprecation")
                    boolean ok = true;
                    vibrator.vibrate(safeMs);
                    didVibrate = ok;
                }
            }
        } catch (Throwable ignored) {
        }

        if (!didVibrate && webView != null) {
            try {
                final int constant = "heavy".equals(kind)
                        ? HapticFeedbackConstants.LONG_PRESS
                        : HapticFeedbackConstants.KEYBOARD_TAP;
                webView.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            webView.performHapticFeedback(constant);
                        } catch (Throwable ignored) {
                        }
                    }
                });
                didVibrate = true;
            } catch (Throwable ignored) {
            }
        }

        return didVibrate;
    }

    @JavascriptInterface
    public boolean pattern(String csvTimings) {
        if (csvTimings == null || csvTimings.trim().isEmpty()) {
            return pulse(22, "tap");
        }
        try {
            String[] parts = csvTimings.split(",");
            long[] timings = new long[parts.length + 1];
            timings[0] = 0L;
            long totalMs = 0L;
            for (int i = 0; i < parts.length; i++) {
                long v = Math.max(0L, Math.min(200L, Long.parseLong(parts[i].trim())));
                timings[i + 1] = v;
                totalMs += v;
            }
            if (totalMs <= 0L) return false;

            Vibrator vibrator = getVibrator();
            if (vibrator != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    VibrationEffect effect = VibrationEffect.createWaveform(timings, -1);
                    VibrationAttributes attrs = new VibrationAttributes.Builder()
                            .setUsage(VibrationAttributes.USAGE_TOUCH)
                            .build();
                    vibrator.vibrate(effect, attrs);
                    return true;
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    VibrationEffect effect = VibrationEffect.createWaveform(timings, -1);
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                    vibrator.vibrate(effect, attrs);
                    return true;
                } else {
                    @SuppressWarnings("deprecation")
                    boolean ok = true;
                    vibrator.vibrate(timings, -1);
                    return ok;
                }
            }
        } catch (Throwable ignored) {
        }
        return pulse(22, "tap");
    }
}
