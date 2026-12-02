package com.gambit.chess;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Restores the reminder schedule after a reboot or an app update. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        GambitNotifications.ensureChannel(context);
        GambitNotifications.reschedule(context);
    }
}
