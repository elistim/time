package ru.elitepuma.time;

final class Presence {
 // No SSID permission or no location service means unknown, never a departure.
 static long transition(boolean was, Boolean connected, long pending, long now, int wait) {
  if (connected==null) return pending;
  if (connected) return !was ? -1 : 0;
  if (!was) return 0;
  long lost=pending>0 && pending<=now ? pending : now;
  return now-lost>=wait ? -2 : lost;
 }
}
