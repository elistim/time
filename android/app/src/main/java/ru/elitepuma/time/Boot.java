package ru.elitepuma.time;
import android.app.*;
import android.content.*;
import android.os.Build;

public class Boot extends BroadcastReceiver {
 public void onReceive(Context c,Intent intent){
  String action=intent.getAction();
  if(!Intent.ACTION_BOOT_COMPLETED.equals(action)&&!Intent.ACTION_MY_PACKAGE_REPLACED.equals(action))return;
  SharedPreferences p=c.getSharedPreferences("office",0);
  if(!p.getBoolean("enabled",false)||!p.contains("secret"))return;
  try{
   if(c.checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION")==0&&Watch.location(c)){
    c.startForegroundService(new Intent(c,Watch.class));
    return;
   }
  }catch(RuntimeException ignored){}
  remind(c);
 }
 static void remind(Context c){
  NotificationManager nm=c.getSystemService(NotificationManager.class);
  nm.createNotificationChannel(new NotificationChannel("changes","События рабочего дня",NotificationManager.IMPORTANCE_DEFAULT));
  PendingIntent open=PendingIntent.getActivity(c,1,new Intent(c,Main.class),PendingIntent.FLAG_IMMUTABLE);
  nm.notify(14,new Notification.Builder(c,"changes").setContentTitle("Time · Возобновите автоучёт")
   .setContentText("Нажмите, чтобы проверить геолокацию и запустить наблюдение")
   .setSmallIcon(android.R.drawable.ic_menu_recent_history).setContentIntent(open).setAutoCancel(true).build());
 }
}
