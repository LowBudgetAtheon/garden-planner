package com.lowbudgetatheon.gardenplanner;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Puts the notification alarms back after a restart or an app update. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) Notifier.schedule(c);
    }
}
