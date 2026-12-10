package ru.elitepuma.time;
import android.app.*;
import android.os.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.widget.*;
import android.view.*;
import android.text.InputType;
import android.net.Uri;
import android.provider.Settings;
import java.util.regex.*;

public class Main extends Activity implements SharedPreferences.OnSharedPreferenceChangeListener {
 SharedPreferences p;
 LinearLayout box;
 TextView status,history,bootState;
 EditText ssid,key;
 Button start,pick;
 int dp(int i){return Math.round(i*getResources().getDisplayMetrics().density);}
 GradientDrawable bg(int c){GradientDrawable g=new GradientDrawable();g.setColor(c);g.setCornerRadius(dp(16));return g;}
 <T extends TextView>T add(T v,String label,int size,int color,int margin){
  v.setText(label);v.setTextSize(size);v.setTextColor(color);
  LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(margin);box.addView(v,lp);return v;
 }
 TextView text(String s,int size,int margin){return add(new TextView(this),s,size,0xffc2cfe4,margin);}
 Button button(String s,boolean main,View.OnClickListener fn){
  Button b=add(new Button(this),s,16,main?0xff0d2131:0xffadf4dc,12);
  b.setAllCaps(false);b.setBackground(bg(main?0xff9debd0:0xff1a2b43));b.setMinHeight(dp(52));b.setOnClickListener(fn);return b;
 }
 EditText field(String hint){
  EditText e=add(new EditText(this),"",16,Color.WHITE,8);
  e.setBackground(bg(0xff192942));e.setHint(hint);e.setHintTextColor(0xff9daec5);
  e.setPadding(dp(14),dp(15),dp(14),dp(15));e.setSingleLine();return e;
 }
 public void onCreate(Bundle b){
  super.onCreate(b);p=getSharedPreferences("office",0);
  ScrollView page=new ScrollView(this);page.setBackgroundColor(0xff0b1424);
  page.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;});
  box=new LinearLayout(this);box.setOrientation(LinearLayout.VERTICAL);box.setPadding(dp(22),dp(18),dp(22),dp(42));page.addView(box);setContentView(page);
  text("ELITEPUMA     /     TIME",13,8).setTextColor(0xff9debd0);
  text("Рабочий день",32,10).setTypeface(Typeface.DEFAULT_BOLD);
  status=text("",18,16);status.setBackground(bg(0xff162c42));status.setPadding(dp(16),dp(18),dp(16),dp(18));
  history=text("",14,8);
  text("Офисный Wi-Fi",17,24);ssid=field("Точное название сети");ssid.setText(p.getString("ssid",""));
  pick=button("Выбрать текущий Wi-Fi",false,v->permissions(1));
  text("Для чтения имени Wi-Fi включите геолокацию и разрешите точное местоположение при использовании. Координаты не собираются.",14,10);
  button("Открыть настройки геолокации",false,v->startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)));
  text("Ключ телефона",17,24);
  text("На сайте откройте «Автоучёт по Wi-Fi», создайте ключ и вставьте обе строки вместе.",14,6);
  button("Открыть time.elitepuma.ru",false,v->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://time.elitepuma.ru/"))));
  key=field("X-Device-User и X-Device");key.setSingleLine(false);key.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD|InputType.TYPE_TEXT_FLAG_MULTI_LINE);key.setMaxLines(4);key.setSaveEnabled(false);key.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
  text("Задержка ухода",17,20);
  Spinner delay=new Spinner(this);
  int[] waits={0,60,180,300,600,900};
  delay.setAdapter(new ArrayAdapter<String>(this,android.R.layout.simple_spinner_dropdown_item,new String[]{"Сразу","1 минута","3 минуты","5 минут","10 минут","15 минут"}));
  box.addView(delay,new LinearLayout.LayoutParams(-1,dp(54)));
  for(int j=0;j<waits.length;j++)if(waits[j]==p.getInt("wait",300))delay.setSelection(j);
  delay.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
   public void onNothingSelected(AdapterView<?> a){}
   public void onItemSelected(AdapterView<?> a,View v,int pos,long id){p.edit().putInt("wait",waits[pos]).apply();}
  });
  text("При коротком разрыве смена продолжится. Если вы ушли, в табель попадёт время отключения.",14,4);
  start=button("",true,v->{if(Watch.running)pause();else permissions(2);});
  text("Автозапуск на iQOO",18,22);
  bootState=text("",14,8);
  text("Для автоматического старта после разблокировки разрешите местоположение «Всегда» и автозапуск в настройках системы. Разрешите фоновую работу без ограничений. Приложение читает имя сети, координаты не запрашивает.",14,8);
  button("Настройки приложения",false,v->startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()))));
  button("Настройки уведомлений",false,v->startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName())));
  button("Проверил предупреждение",false,v->p.edit().remove("warning").apply());
  Button disable=button("Отменить автозапуск",false,v->p.edit().putBoolean("enabled",false).commit());
  disable.setTag("cancelBoot");
  button("Забыть ключ и настройки",false,v->{if(Watch.running){msg("Сначала выключите наблюдение");return;}
    new AlertDialog.Builder(this).setMessage("Удалить настройки и неотправленные события? Ключ на сайте отзывается отдельно.").setPositiveButton("Удалить",(d,w)->{p.edit().clear().commit();ssid.setText("");key.setText("");update();}).setNegativeButton("Отмена",null).show();});
  update();
 }
 void pause(){new AlertDialog.Builder(this).setMessage("Остановить наблюдение? Текущая сессия останется открытой. При необходимости завершите её на сайте.").setPositiveButton("Остановить",(d,w)->{p.edit().putBoolean("enabled",false).commit();stopService(new Intent(this,Watch.class));status.postDelayed(this::update,500);}).setNegativeButton("Отмена",null).show();}
 void permissions(int code){
  if(checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")!=0){
   requestPermissions(new String[]{"android.permission.ACCESS_COARSE_LOCATION","android.permission.ACCESS_FINE_LOCATION"},code);return;}
  if(code==2&&Build.VERSION.SDK_INT>=33&&checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=0){
   requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},3);return;}
  act(code);
 }
 public void onRequestPermissionsResult(int code,String[] names,int[] results){
  super.onRequestPermissionsResult(code,names,results);
  if(checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")!=0){msg("Разрешите точное местоположение в настройках приложения");return;}
  if(code==3)act(2);else permissions(code);
 }
 void act(int code){
  try{
   if(!Watch.location(this)){msg("Включите геолокацию");return;}
   if(code==1){String s=Watch.network(this);if(s==null||s.isEmpty())msg("Подключитесь к Wi-Fi и проверьте разрешения");else ssid.setText(s);return;}
   String s=ssid.getText().toString(),k=key.getText().toString().trim();
   if(s.trim().isEmpty()){msg("Укажите офисную сеть");return;}
   SharedPreferences.Editor edit=p.edit();
   if(!k.isEmpty()){
    Matcher user=Pattern.compile("(?i)X-Device-User:\\s*([^\\s]+)").matcher(k);
    Matcher token=Pattern.compile("(?i)X-Device:\\s*([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])").matcher(k);
    if(!user.find()||!token.find()){msg("Вставьте обе строки ключа с сайта");return;}
    if(!user.group(1).equals(p.getString("user",""))&&p.getString("queue","").length()>0){msg("Сначала отправьте очередь предыдущего пользователя");return;}
    edit.putString("user",user.group(1)).putString("secret",Watch.crypt(token.group(1),true));
   }else if(!p.contains("secret")){msg("Вставьте ключ телефона");return;}
   if(!edit.putString("ssid",s).commit())throw new Exception();
   key.setText("");startForegroundService(new Intent(this,Watch.class));start.setEnabled(false);start.postDelayed(this::update,700);
  }catch(Exception ex){msg("Не удалось включить наблюдение. Проверьте разрешения и ключ.");}
 }
 void msg(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
 void update(){
  boolean on=Watch.running;
  box.findViewWithTag("cancelBoot").setVisibility(!on&&p.getBoolean("enabled",false)?View.VISIBLE:View.GONE);
  bootState.setText((checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION")==0?"Фоновое разрешение получено":"Нужно разрешение «Всегда»")+" · "+(p.getBoolean("enabled",false)?"запуск после перезагрузки включён":"наблюдение выключено"));
  status.setText(on?p.getString("status","Проверяю сеть…"):"Наблюдение выключено");
  history.setText(p.getString("today","")+"\n"+(p.contains("warning")?p.getString("warning","")+"\n":"")+p.getString("last","")+(!p.getString("queue","").isEmpty()?"\nЕсть неотправленные события":""));
  ssid.setEnabled(!on);key.setEnabled(!on);pick.setEnabled(!on);start.setEnabled(true);
  key.setHint(p.contains("secret")?"Ключ сохранён":"X-Device-User и X-Device");
  start.setText(on?"Выключить наблюдение":"Включить автоучёт");
 }
 public void onSharedPreferenceChanged(SharedPreferences prefs,String name){update();}
 protected void onResume(){super.onResume();p.registerOnSharedPreferenceChangeListener(this);update();}
 protected void onPause(){p.unregisterOnSharedPreferenceChangeListener(this);super.onPause();}
}

