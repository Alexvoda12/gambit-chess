package com.gambit.chess;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles the "Позже" action on a reminder. */
public class NotificationActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        if (GambitNotifications.ACTION_SNOOZE.equals(intent.getAction())) {
            String type = intent.getStringExtra(GambitNotifications.EXTRA_TYPE);
            GambitNotifications.snooze(context, type);
        }
    }
}
