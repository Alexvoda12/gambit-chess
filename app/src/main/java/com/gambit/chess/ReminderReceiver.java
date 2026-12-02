package com.gambit.chess;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Receives the alarms scheduled by {@link GambitNotifications}. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String type = intent.getStringExtra(GambitNotifications.EXTRA_TYPE);
        GambitNotifications.show(context, type);
    }
}
