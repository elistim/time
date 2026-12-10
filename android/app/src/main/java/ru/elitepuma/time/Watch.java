package ru.elitepuma.time;
import android.app.*;
import android.content.*;
import android.os.*;
import android.net.*;
import android.net.wifi.*;
import android.location.LocationManager;
import android.security.keystore.*;
import android.util.Base64;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.HttpsURLConnection;
import java.net.URL;
import java.io.*;
import org.json.JSONObject;
import java.util.concurrent.*;
import java.util.Date;
import java.text.SimpleDateFormat;

public class Watch extends Service {
 static volatile boolean running;
 SharedPreferences p;
 ConnectivityManager cm;
 NotificationManager notifications;
 ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 long retryAt;
 String shown="";
 static boolean location(Context c){return c.getSystemService(LocationManager.class).isLocationEnabled();}
 static String network(Context c){
  if(!location(c)||c.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")!=0)return null;
  WifiManager wm=c.getApplicationContext().getSystemService(WifiManager.class);
  if(!wm.isWifiEnabled())return "";
  WifiInfo wifi=wm.getConnectionInfo();
  if(wifi==null||wifi.getNetworkId()==-1){
   ConnectivityManager cm=c.getSystemService(ConnectivityManager.class);
   for(Network n:cm.getAllNetworks()){
    NetworkCapabilities cap=cm.getNetworkCapabilities(n);
    if(cap!=null&&cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!cap.hasTransport(NetworkCapabilities.TRANSPORT_VPN))return null;
   }
   return "";
  }
  String s=wifi.getSSID();
  if(s==null||s.isEmpty()||s.equals("<unknown ssid>"))return null;
  return s.startsWith("\"")&&s.endsWith("\"")?s.substring(1,s.length()-1):s;
 }
 static String crypt(String value,boolean encrypt)throws Exception{
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
  if(!store.containsAlias("office")&&encrypt){
   KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
   gen.init(new KeyGenParameterSpec.Builder("office",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
   gen.generateKey();
  }
  SecretKey key=(SecretKey)store.getKey("office",null);
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
  if(encrypt){
   cipher.init(Cipher.ENCRYPT_MODE,key);
   return Base64.encodeToString(cipher.getIV(),2)+"."+Base64.encodeToString(cipher.doFinal(value.getBytes("UTF-8")),2);
  }
  int cut=value.indexOf('.');
  cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.decode(value.substring(0,cut),2)));
  return new String(cipher.doFinal(Base64.decode(value.substring(cut+1),2)),"UTF-8");
 }
 Notification note(String s){
  PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE);
  return new Notification.Builder(this,"office").setContentTitle("Time · Офис").setContentText(s).setOnlyAlertOnce(true).setOngoing(true).setSmallIcon(android.R.drawable.ic_menu_recent_history).setContentIntent(open).build();
 }
 void show(String s){
  if(s.equals(shown))return;
  shown=s;p.edit().putString("status",s).apply();
  notifications.notify(11,note(s));
 }
 ConnectivityManager.NetworkCallback cb=new ConnectivityManager.NetworkCallback(){
  public void onAvailable(Network n){wake();}
  public void onLost(Network n){wake();}
  public void onCapabilitiesChanged(Network n,NetworkCapabilities c){wake();}
 };
 void wake(){if(!worker.isShutdown())try{worker.schedule(this::tick,1,TimeUnit.SECONDS);}catch(RejectedExecutionException ignored){}}
 public int onStartCommand(Intent i,int flags,int id){
  if(running)return START_STICKY;
  p=getSharedPreferences("office",0);
  notifications=getSystemService(NotificationManager.class);
  notifications.createNotificationChannel(new NotificationChannel("office","Учёт времени",NotificationManager.IMPORTANCE_LOW));
  try{
   startForeground(11,note("Проверяю сеть…"));
   cm=getSystemService(ConnectivityManager.class);
   cm.registerNetworkCallback(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(),cb);
   running=true;worker.scheduleWithFixedDelay(this::tick,0,30,TimeUnit.SECONDS);
   return START_STICKY;
  }catch(Exception ex){p.edit().putString("last","Проверьте разрешения и включите наблюдение снова").apply();stopSelf();return START_NOT_STICKY;}
 }
 void tick(){
  if(!running)return;
  try{
   String s=network(this);
   String q=p.getString("queue","");
   boolean was=p.getBoolean("inside",false);
   boolean inside=s==null?was:s.equals(p.getString("ssid",""));
   long now=System.currentTimeMillis()/1000;
   if(was!=inside){
    q+= (inside?"arrive":"leave")+","+now+";";
    p.edit().putBoolean("inside",inside).putString("queue",q).commit();retryAt=0;
   }
   String state=s==null?"Не вижу имя сети. Проверьте геолокацию":inside?"В офисе · Wi-Fi подключён":"Вне офиса · ожидаю Wi-Fi";
   if(!q.isEmpty()&&SystemClock.elapsedRealtime()<retryAt)return;
   while(!q.isEmpty()&&running){
    int sep=q.indexOf(';');
    String[] item=q.substring(0,sep).split(",");
    long at=Long.parseLong(item[1]);
    String result;
    if(now-at>86400){
     result="Событие старше суток, проверьте время вручную";
     p.edit().putString("warning",result).commit();
    }else{
     result=send(item[0],at);
    }
    q=q.substring(sep+1);
    String stamp=new SimpleDateFormat("dd.MM HH:mm",java.util.Locale.ROOT).format(new Date(at*1000));
    p.edit().putString("queue",q).putString("last",stamp+" · "+result).commit();
   }
   if(running)show(state);
  }catch(Exception e){
   retryAt=SystemClock.elapsedRealtime()+25000;
   if(running)show(e instanceof ProtocolIssue?e.getMessage():"Нет связи с Time · повтор через 30 с");
  }
 }
 static class ProtocolIssue extends Exception{ProtocolIssue(String m){super(m);}}
 String send(String event,long at)throws Exception{
  HttpsURLConnection c=(HttpsURLConnection)new URL("https://time.elitepuma.ru/api/wifi").openConnection();
  try{
   c.setInstanceFollowRedirects(false);c.setConnectTimeout(8000);c.setReadTimeout(10000);
   c.setRequestMethod("POST");c.setDoOutput(true);
   c.setRequestProperty("Content-Type","application/json");
   c.setRequestProperty("X-Device-User",p.getString("user",""));
   c.setRequestProperty("X-Device",crypt(p.getString("secret",""),false));
   byte[] body=new JSONObject().put("event",event).put("at",at).toString().getBytes("UTF-8");
   c.setFixedLengthStreamingMode(body.length);
   try(OutputStream out=c.getOutputStream()){out.write(body);}
   int status=c.getResponseCode();
   if(status>=300&&status<400)throw new ProtocolIssue("Nginx требует вход. Настройте /api/wifi");if(status!=200)throw new ProtocolIssue(status==422?"Проверьте системное время":"HTTP "+status+" · проверьте ключ и Nginx");
   try(BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
    String line=r.readLine();
    if(line==null||!line.startsWith("{"))throw new ProtocolIssue("Сервер запрашивает вход · проверьте Nginx");
    switch(new JSONObject(line).getString("result")){
     case "started":return "Рабочий день начат";
     case "stopped":return "Работа завершена";
     case "resumed":return "Сессия продолжена";
     case "unchanged":return "Таймер без изменений";
     case "duplicate":return "Повтор пропущен";
     default:throw new ProtocolIssue("Неизвестный ответ Time");
    }
   }
  }finally{c.disconnect();}
 }
 public IBinder onBind(Intent i){return null;}
 public void onDestroy(){running=false;worker.shutdownNow();if(cm!=null)try{cm.unregisterNetworkCallback(cb);}catch(Exception ignored){}super.onDestroy();}
}

