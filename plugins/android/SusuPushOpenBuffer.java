package com.susu.push;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.Intent;
import org.json.JSONObject;
import java.util.regex.Pattern;

/** Only validated navigation pointers are saved. Notification text is never persisted here. */
public final class SusuPushOpenBuffer {
    private static final String FILE = "susu_push_open_v1";
    private static final Pattern UUID = Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
    private SusuPushOpenBuffer() {}
    public static boolean valid(String value) { return value != null && UUID.matcher(value).matches(); }

    public static JSONObject parsePointer(String rawExtras) {
        if (rawExtras == null || rawExtras.length() > 4096) return null;
        try {
            JSONObject extras = new JSONObject(rawExtras);
            String id = extras.optString("notification_id", ""), dorm = extras.optString("dorm_id", "");
            if (!valid(id) || !valid(dorm)) return null;
            JSONObject pointer = new JSONObject();
            pointer.put("notification_id", id); pointer.put("dorm_id", dorm);
            for (String key : new String[]{"task_id", "poll_id"}) {
                String value = extras.optString(key, ""); if (valid(value)) pointer.put(key, value);
            }
            return pointer;
        } catch (Exception ignored) { return null; }
    }

    public static synchronized void save(Context context, String rawExtras) {
        JSONObject pointer = parsePointer(rawExtras);
        if (pointer == null) return;
        persist(context, pointer);
    }

    private static synchronized void persist(Context context, JSONObject pointer) {
        try {
            SharedPreferences.Editor edit = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().clear()
                .putString("notification_id", pointer.getString("notification_id")).putString("dorm_id", pointer.getString("dorm_id")).putLong("at", System.currentTimeMillis());
            for (String key : new String[]{"task_id", "poll_id"}) {
                String value = pointer.optString(key, "");
                if (valid(value)) edit.putString(key, value);
            }
            edit.apply();
        } catch (Exception ignored) { /* A malformed external pointer must not crash or log raw extras. */ }
    }

    public static JSONObject parseIntentPayload(String raw) {
        if (raw == null || raw.length() > 8192) return null;
        try {
            Object extras = new JSONObject(raw).opt("n_extras");
            if (extras instanceof JSONObject || extras instanceof String) return parsePointer(extras.toString());
        } catch (Exception ignored) { /* Only the documented JPush envelope is accepted. */ }
        return null;
    }

    public static synchronized JSONObject captureIntent(Context context, Intent intent) {
        if (intent == null) return null;
        try {
            // Huawei uses data; JPush and the other vendors use JMessageExtra.
            JSONObject pointer = parseIntentPayload(intent.getDataString());
            if (pointer == null) pointer = parseIntentPayload(intent.getStringExtra("JMessageExtra"));
            if (pointer != null) persist(context, pointer);
            return pointer;
        } catch (Exception ignored) { return null; }
    }

    public static synchronized JSONObject consume(Context context, String dorm) {
        if (!valid(dorm)) return null;
        SharedPreferences prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
        long age = System.currentTimeMillis() - prefs.getLong("at", 0);
        if (age < 0 || age > 86400000L) { prefs.edit().clear().apply(); return null; }
        if (!dorm.equals(prefs.getString("dorm_id", ""))) return null;
        try {
            String id = prefs.getString("notification_id", "");
            if (!valid(id)) { prefs.edit().clear().apply(); return null; }
            JSONObject result = new JSONObject();
            for (String key : new String[]{"notification_id", "dorm_id", "task_id", "poll_id"}) {
                String value = prefs.getString(key, "");
                if (valid(value)) result.put(key, value);
            }
            prefs.edit().clear().apply();
            return result;
        } catch (Exception ignored) { return null; }
    }

    public static synchronized void acknowledge(Context context, String id) {
        SharedPreferences prefs = context.getSharedPreferences(FILE, Context.MODE_PRIVATE);
        if (valid(id) && id.equals(prefs.getString("notification_id", ""))) prefs.edit().clear().apply();
    }
    public static synchronized void clear(Context context) { context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().clear().apply(); }
}
