package com.susu.push;

import android.content.Context;
import cn.jiguang.plugins.push.receiver.JPushModuleReceiver;
import cn.jpush.android.api.NotificationMessage;

public final class SusuPushReceiver extends JPushModuleReceiver {
    @Override
    public void onNotifyMessageOpened(Context context, NotificationMessage message) {
        if (message == null) return;
        SusuPushOpenBuffer.save(context, message.notificationExtras);
        // Keep the pinned upstream SDK's normal launch, vendor and click reporting behavior.
        super.onNotifyMessageOpened(context, message);
    }
}
