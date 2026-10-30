package com.susu.push;

import android.app.Activity;
import android.content.Intent;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.ViewManager;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import org.json.JSONObject;

public final class SusuPushPackage implements ReactPackage {
    @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
        return Collections.<NativeModule>singletonList(new OpenModule(context));
    }
    @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) { return Collections.emptyList(); }

    public static final class OpenModule extends ReactContextBaseJavaModule implements ActivityEventListener, LifecycleEventListener {
        private volatile boolean capturedInitialIntent = false;
        OpenModule(ReactApplicationContext context) {
            super(context);
            context.addActivityEventListener(this); context.addLifecycleEventListener(this);
            captureInitialIntent();
        }
        @Override public String getName() { return "SusuPushOpenModule"; }
        private WritableMap event(JSONObject extras) {
            WritableMap result = Arguments.createMap(), fields = Arguments.createMap();
            Iterator<String> keys = extras.keys();
            while (keys.hasNext()) { String key = keys.next(); fields.putString(key, extras.optString(key, "")); }
            result.putString("notificationEventType", "notificationOpened"); result.putMap("extras", fields);
            return result;
        }
        private void capture(Intent intent) {
            JSONObject pointer = SusuPushOpenBuffer.captureIntent(getReactApplicationContext(), intent);
            if (pointer == null) return;
            // The private buffer survives if JS/identity listeners are not ready for this event.
            try {
                getReactApplicationContext().getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit("SusuPushOpen", event(pointer));
            } catch (RuntimeException ignored) { /* Never log external Intent contents. */ }
        }
        private void captureInitialIntent() {
            Activity activity = getCurrentActivity();
            if (capturedInitialIntent || activity == null) return;
            capturedInitialIntent = true; capture(activity.getIntent());
        }
        @Override public void onNewIntent(Intent intent) { capturedInitialIntent = true; capture(intent); }
        @Override public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {}
        @Override public void onHostResume() { captureInitialIntent(); }
        @Override public void onHostPause() {}
        @Override public void onHostDestroy() {}
        @Override public void invalidate() {
            getReactApplicationContext().removeActivityEventListener(this); getReactApplicationContext().removeLifecycleEventListener(this);
            super.invalidate();
        }
        @ReactMethod public void consumePendingOpen(String dormId, Callback callback) {
            JSONObject extras = SusuPushOpenBuffer.consume(getReactApplicationContext(), dormId);
            if (extras == null) { callback.invoke((Object) null); return; }
            callback.invoke(event(extras));
        }
        @ReactMethod public void acknowledgeOpen(String id) { SusuPushOpenBuffer.acknowledge(getReactApplicationContext(), id); }
        @ReactMethod public void clearPendingOpen() { SusuPushOpenBuffer.clear(getReactApplicationContext()); }
    }
}
