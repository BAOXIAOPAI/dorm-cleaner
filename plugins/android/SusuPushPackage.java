package com.susu.push;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Callback;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.ViewManager;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import org.json.JSONObject;

public final class SusuPushPackage implements ReactPackage {
    @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
        return Collections.<NativeModule>singletonList(new OpenModule(context));
    }
    @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) { return Collections.emptyList(); }

    public static final class OpenModule extends ReactContextBaseJavaModule {
        OpenModule(ReactApplicationContext context) { super(context); }
        @Override public String getName() { return "SusuPushOpenModule"; }
        @ReactMethod public void consumePendingOpen(String dormId, Callback callback) {
            JSONObject extras = SusuPushOpenBuffer.consume(getReactApplicationContext(), dormId);
            if (extras == null) { callback.invoke((Object) null); return; }
            WritableMap result = Arguments.createMap(), fields = Arguments.createMap();
            Iterator<String> keys = extras.keys();
            while (keys.hasNext()) { String key = keys.next(); fields.putString(key, extras.optString(key, "")); }
            result.putString("notificationEventType", "notificationOpened"); result.putMap("extras", fields);
            callback.invoke(result);
        }
        @ReactMethod public void acknowledgeOpen(String id) { SusuPushOpenBuffer.acknowledge(getReactApplicationContext(), id); }
        @ReactMethod public void clearPendingOpen() { SusuPushOpenBuffer.clear(getReactApplicationContext()); }
    }
}
