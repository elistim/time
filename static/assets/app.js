const currentTimer = document.querySelector("#currentTimer");
const currentNote = document.querySelector("#currentNote");
const statusEl = document.querySelector("#status");
const noteInput = document.querySelector("#noteInput");
const startBtn = document.querySelector("#startBtn");
const stopBtn = document.querySelector("#stopBtn");
const refreshBtn = document.querySelector("#refreshBtn");
const sessionsTitle = document.querySelector("#sessionsTitle");
const sessionsEl = document.querySelector("#sessions");
const calendarTitle = document.querySelector("#calendarTitle");
const calendarGrid = document.querySelector("#calendarGrid");
const prevMonthBtn = document.querySelector("#prevMonthBtn");
const todayMonthBtn = document.querySelector("#todayMonthBtn");
const nextMonthBtn = document.querySelector("#nextMonthBtn");

const totals = {
  today: document.querySelector("#todayTotal"),
  week: document.querySelector("#weekTotal"),
  month: document.querySelector("#monthTotal"),
  all: document.querySelector("#allTotal"),
};

const search = document.querySelector("#search");
const el = id => document.getElementById(id);
const years = new Map();
function yearData(year) {
  const previous = years.get(year);
  if (previous && Date.now() < previous.retry) return previous;
  const entry = {days:previous?.days || {}, retry:Infinity, source:"loading"};
  years.set(year,entry);
  fetch("/api/calendar/"+year).then(r=>{if(!r.ok) throw Error();return r.json()})
    .then(body=>Object.assign(entry,body))
    .catch(()=>entry.source="missing")
    .finally(()=>{entry.retry=Date.now()+ (["missing","fallback"].includes(entry.source)?1800000:86400000);render({preserveEditor:true});});
  return entry;
}
function netDelta(){
  const t=state?.breaks?.[state.today];
  const delta=activeDelta();
  if(!t) return delta;
  if(t.override!==null) return Math.max(0,t.gross+delta-t.override*60)-(t.gross-t.seconds);
  if(!t.auto) return delta;
  const start = t.until_noon;
  if (!Number.isFinite(start)) return delta;
  const lunch = Math.max(0, Math.min(delta, start + 3600) - Math.max(0, start));
  return delta - lunch;
}
let chosen;
function editBreak(key) {
  chosen=key;
  const b=state.breaks[key];
  el("dayName").textContent=key.split("-").reverse().join(".");
  el("worked").textContent="Присутствие "+formatDuration(b.gross)+" · Вычет "+formatDuration(b.seconds);
  el("minutes").value=b.override??"";
  el("lunch").returnValue="";
  el("lunch").showModal();
}
el("lunch").onclose=async()=>{
  if(el("lunch").returnValue!=="save") return;
  try {await request("/api/break",{method:"PUT",body:JSON.stringify({day:chosen,minutes:el("minutes").value===""?null:Number(el("minutes").value)})});}
  catch {alert("Не удалось изменить обед");}
};
const settings = el("settings");
const devicePanel = settings.querySelector(".device");
const clearKey = () => { el("credentials").textContent = ""; };
el("settingsOpen").onclick = () => {
  settings.showModal();
  settings.scrollTop = 0;
};
el("settingsClose").onclick = () => settings.close();
settings.onclick = e => {
  if (e.target !== settings) return;
  const r = settings.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) settings.close();
};
settings.onclose = () => {
  el("sessionPanel").open = false;
  clearKey();
  devicePanel.open = false;
  el("vacations").open = false;
  el("awayMessage").textContent = "";
};
devicePanel.ontoggle = () => {
  if (devicePanel.open) el("vacations").open = false;
  else clearKey();
};
el("vacations").addEventListener("toggle", () => {
  if (el("vacations").open) devicePanel.open = false;
});
for(const id of ["pair","revoke"]) el(id).onclick=async()=>{
  if(!confirm(id==="pair"?"Создать новый ключ? Старый перестанет работать.":"Отключить телефон?")) return;
  const out=el("credentials");
  out.textContent="";
  try {
    const r=await fetch("/api/device",{method:"POST",headers:{"X-Pair":id==="pair"?"create":"revoke"}});
    if(!r.ok) throw Error();
    const body=await r.json();
    if (state) state.paired = Boolean(body.token);
    if (!settings.open || !devicePanel.open) return;
    out.textContent=body.token?"X-Device-User: "+body.user+"\nX-Device: "+body.token:"Ключ отозван";
  }catch{out.textContent="Войдите в аккаунт через настроенный сервер";}
};

search.oninput = renderSessions;
noteInput.onkeydown = e => { if(e.key === "Enter") startBtn.click(); };
localStorage.removeItem("workTimeState");
let state = null;
const onLeave = key => state?.vacations?.some(v=>v.start<=key && key<=v.end);
const humanDate = key => key.split("-").reverse().join(".");
let lastPeriods = "";
function listVacations(){
  const periods = state?.vacations || [];
  const signature = JSON.stringify(periods);
  if (signature === lastPeriods) return;
  lastPeriods = signature;
  el("periods").replaceChildren(...periods.map(period => {
    const row = document.createElement("div");
    const label = humanDate(period.start) + " — " + humanDate(period.end);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Убрать";
    btn.onclick = () => {
      if(confirm("Убрать отпуск " + label + " и вернуть часы в норму?"))
        saveVacation({...period, remove:true}, btn);
    };
    row.append(label,btn);
    return row;
  }));
}
async function saveVacation(period,button){
  button.disabled = true;
  const msg = el("awayMessage");
  msg.textContent = "Сохраняю…";
  try {
    await request("/api/vacation",{method:"PUT",body:JSON.stringify(period)});
    msg.textContent = period.remove ? "Отпуск удалён" : "Отпуск сохранён";
    if(!period.remove){
      visibleMonth = new Date(period.start+"T00:00:00");
      visibleMonth.setDate(1);
      render({preserveEditor:true});
    }
  } catch(error){
    let detail;
    try {detail=JSON.parse(error.message).detail;} catch {}
    msg.textContent = typeof detail==="string" ? detail : "Не удалось сохранить отпуск. Проверьте даты и подключение.";
  } finally {button.disabled=false;}
}
el("vacations").ontoggle = () => {
  if(el("vacations").open){
    const first = localDateKey(visibleMonth);
    el("awayFrom").value = el("awayTo").value = state?.today?.slice(0,7)===first.slice(0,7) ? state.today : first;
    el("awayTo").min=el("awayFrom").value;
  }
};
el("awayFrom").onchange = () => {
  el("awayTo").min=el("awayFrom").value;
  if(el("awayTo").value<el("awayFrom").value) el("awayTo").value=el("awayFrom").value;
};
el("vacationForm").onsubmit = e => {
  e.preventDefault();
  saveVacation({start:el("awayFrom").value,end:el("awayTo").value},el("vacationForm").querySelector("button"));
};
let visibleMonth = new Date();
visibleMonth.setDate(1);
visibleMonth.setHours(0, 0, 0, 0);
let editingSessionId = null;

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDuration(seconds, withSeconds = false) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = Math.floor(seconds % 60);
  return withSeconds ? `${pad(hours)}:${pad(minutes)}:${pad(rest)}` : `${pad(hours)}:${pad(minutes)}`;
}

function parseDate(value) {
  return new Date(value);
}

function toDateTimeLocalValue(date) {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-") + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromDateTimeLocalValue(value) {
  return value ? new Date(value).toISOString() : null;
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}-${month}-${day}`;
}

function activeDuration() {
  if (!state?.active?.start) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - parseDate(state.active.start).getTime()) / 1000));
}

function activeDelta() {
  if (!state?.running || !state.receivedAt) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - state.receivedAt) / 1000));
}

function render(options = {}) {
  const { preserveEditor = false } = options;
  el("dateLabel").textContent=new Date().toLocaleDateString("ru",{weekday:"long",day:"numeric",month:"long"});
  const running = Boolean(state?.running);
  statusEl.textContent = running ? "В работе" : "остановлено";
  statusEl.classList.toggle("running", running);
  startBtn.disabled = running;
  stopBtn.disabled = !running;

  if (state?.totals) {
    const day = state.breaks?.[state.today];
    const gross = (day?.gross ?? state.totals.today) + activeDelta();
    const worked = state.totals.today + netDelta();
    const lunch = Math.max(0, gross - worked);
    currentTimer.textContent = formatDuration(worked, true);
    el("dailyNet").textContent = "До вычета " + formatDuration(gross, true)
      + " · Обед " + formatDuration(lunch, true);
    currentNote.textContent = running
      ? "Сессия " + formatDuration(activeDuration(), true) + (state.active.note ? " · " + state.active.note : "")
      : "Таймер остановлен";
    const norm=onLeave(state.today)?0:yearData(Number(state.today.slice(0,4))).days[state.today];
    const target=(norm||8)*3600;
    el("plan").textContent=onLeave(state.today)?"Сегодня отпуск":norm==null?"Норма недоступна":norm?"Сегодня "+norm+" ч работы · обед 12:00–13:00":"Сегодня выходной";
    const ratio = Math.floor(worked / target * 100);
    document.querySelector("#percent").textContent = norm ? ratio+"%" : "—";
    document.querySelector("#dial").style.setProperty("--progress", (norm?Math.min(100,ratio):0)*3.6+"deg");
    document.querySelector("#left").textContent = (worked >= target ? "Сверх цели " : "Осталось ") + formatDuration(Math.abs(target-worked));
    if(!norm) el("left").textContent="";
    totals.today.textContent = formatDuration(worked);
    totals.week.textContent = formatDuration(state.totals.week + netDelta());
    totals.month.textContent = formatDuration(state.totals.month + netDelta());
    totals.all.textContent = formatDuration(state.totals.all + netDelta());
  }

  if (!(preserveEditor && (editingSessionId !== null || sessionsEl.contains(document.activeElement)))) {
    renderSessions();
  }
  if(!preserveEditor || !calendarGrid.contains(document.activeElement)) renderCalendar();
}

function renderSessions() {
  const monthSessions = (state?.sessions || []).filter((session) => {
    if (!(session.note || "").toLowerCase().includes(search.value.trim().toLowerCase())) return false;
    const start = parseDate(session.start);
    return start.getFullYear() === visibleMonth.getFullYear()
      && start.getMonth() === visibleMonth.getMonth();
  });

  sessionsTitle.textContent = `Сессии за ${visibleMonth.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}`;

  if (!monthSessions.length) {
    sessionsEl.innerHTML = '<p class="empty">За этот месяц сессий нет</p>';
    return;
  }

  sessionsEl.replaceChildren(...monthSessions.map((session) => {
    if (editingSessionId === session.id) {
      return renderSessionEditor(session);
    }

    const row = document.createElement("article");
    row.className = "session";

    const left = document.createElement("div");
    const date = document.createElement("span");
    const start = parseDate(session.start);
    const end = session.end ? parseDate(session.end) : null;
    date.textContent = start.toLocaleDateString("ru-RU", { day: "2-digit", month: "long", year: "numeric" });

    const note = document.createElement("small");
    note.textContent = session.note || "Без заметки";
    left.append(date, note);

    const right = document.createElement("div");
    const duration = document.createElement("strong");
    duration.textContent = formatDuration(session.duration) + " до вычета";
    const range = document.createElement("small");
    range.textContent = `${start.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })} - ${end ? end.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "сейчас"}`;
    const editButton = document.createElement("button");
    editButton.className = "session-edit";
    editButton.type = "button";
    editButton.textContent = "Изменить";
    editButton.addEventListener("click", () => {
      editingSessionId = session.id;
      render();
    });

    const deleteButton = document.createElement("button");
    deleteButton.className = "session-delete";
    deleteButton.type = "button";
    deleteButton.textContent = "Удалить сессию";
    deleteButton.addEventListener("click", async () => {
      if (!confirm("Удалить эту сессию?")) {
        return;
      }

      if (editingSessionId === session.id) {
        editingSessionId = null;
      }

      try {
        await request(`/api/session/${session.id}/delete`, { method: "POST" });
      } catch (error) {
        alert(`Не удалось удалить сессию: ${error.message}`);
      }
    });
    const actions = document.createElement("div");
    actions.className = "session-actions";
    actions.append(editButton, deleteButton);
    right.append(duration, range, actions);

    row.append(left, right);
    return row;
  }));
}

function renderSessionEditor(session) {
  const row = document.createElement("article");
  row.className = "session editing";

  const form = document.createElement("form");
  form.className = "session-form";

  const start = parseDate(session.start);
  const end = session.end ? parseDate(session.end) : null;

  const startLabel = document.createElement("label");
  startLabel.textContent = "Начало";
  const startInput = document.createElement("input");
  startInput.type = "datetime-local";
  startInput.required = true;
  startInput.value = toDateTimeLocalValue(start);
  startLabel.append(startInput);

  const endLabel = document.createElement("label");
  endLabel.textContent = "Конец";
  const endInput = document.createElement("input");
  endInput.type = "datetime-local";
  endInput.value = end ? toDateTimeLocalValue(end) : "";
  endLabel.append(endInput);

  const noteLabel = document.createElement("label");
  noteLabel.textContent = "Заметка";
  const noteInputEl = document.createElement("input");
  noteInputEl.type = "text";
  noteInputEl.maxLength = 300;
  noteInputEl.value = session.note || "";
  noteLabel.append(noteInputEl);

  const actions = document.createElement("div");
  actions.className = "session-form-actions";

  const saveButton = document.createElement("button");
  saveButton.type = "submit";
  saveButton.textContent = "Сохранить";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.className = "secondary";
  cancelButton.textContent = "Отмена";
  cancelButton.addEventListener("click", () => {
    editingSessionId = null;
    render();
  });

  actions.append(saveButton, cancelButton);
  form.append(startLabel, endLabel, noteLabel, actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    editingSessionId = null;
    await request(`/api/session/${session.id}`, {
      method: "PUT",
      body: JSON.stringify({
        start: fromDateTimeLocalValue(startInput.value),
        end: fromDateTimeLocalValue(endInput.value),
        note: noteInputEl.value,
      }),
    });
  });

  row.append(form);
  return row;
}

function buildCalendar() {
  const base = new Date();
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 0);
  const startOffset = (monthStart.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - startOffset);
  const totalsByDate = new Map(Object.entries(state?.by_day || {}));

  if (state?.running && state.active?.start) {
    const key = state.today;
    totalsByDate.set(key, (totalsByDate.get(key) || 0) + netDelta());
  }

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = localDateKey(date);

    return {
      key,
      day: date.getDate(),
      seconds: Number(totalsByDate.get(key) || 0),
      currentMonth: date >= monthStart && date <= monthEnd,
      today: key === localDateKey(base),
    };
  });
}

function renderCalendar() {
  if (!calendarGrid || !calendarTitle) {
    return;
  }

  calendarTitle.textContent = visibleMonth.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  const days=buildCalendar();
  const info=yearData(visibleMonth.getFullYear());
  const month=days.filter(d=>d.currentMonth);
  el("pairState").textContent = state?.paired ? "Ключ телефона создан" : "Нет активного ключа";
  listVacations();
  const known=month.every(d=>Number.isFinite(info.days[d.key]));
  const norms=month.map(d=>onLeave(d.key)?0:info.days[d.key]);
  const away=month.filter(d=>onLeave(d.key) && info.days[d.key]>0);
  const excluded=away.reduce((sum,d)=>sum+info.days[d.key],0);
  el("vacationSummary").textContent=known && excluded ? "−"+excluded+" ч за месяц" : "Указать даты";
  const goal=norms.reduce((a,b)=>a+b,0)*3600;
  const actual=month.reduce((sum,d)=>sum+d.seconds,0);
  el("monthPlan").textContent=known ? "Норма "+formatDuration(goal)+"   ·   Зачтено "+formatDuration(actual)+"   ·   "+(goal>=actual?"Осталось ":"Сверх нормы ")+formatDuration(Math.abs(goal-actual)) : "Зачтено "+formatDuration(actual);
  el("metrics").innerHTML=[["Зачтено",actual],...(known?[["Норма",goal],[goal>=actual?"Осталось":"Сверх нормы",Math.abs(goal-actual)]]:[])].map(([label,value])=>`<div class="stat">${label}<b>${formatDuration(value)}</b></div>`).join("");
  el("fill").style.width=(goal?Math.min(100,actual/goal*100):0)+"%";
  el("source").textContent=known ? norms.filter(Boolean).length+" раб. дн. · "+norms.filter(n=>n===7).length+" сокращ. · РФ, 5/2 · XMLCalendar"+(info.source==="fallback"?" (резервная копия)":"")+" · Нажмите на день для правки обеда" : info.source==="loading"?"Загрузка календаря…":"Норма за этот год недоступна";
  calendarGrid.replaceChildren(...days.slice(0,days.slice(35).some(x=>x.currentMonth)?42:35).map((day) => {
    const cell = document.createElement("article");
    cell.className = "calendar-day";
    cell.classList.toggle("muted", !day.currentMonth);
    cell.classList.toggle("today", day.today);
    cell.classList.toggle("worked", day.seconds > 0);

    const number = document.createElement("span");
    number.textContent = day.day;

    const total = document.createElement("strong");
    total.textContent = day.seconds > 0 ? formatDuration(day.seconds) : "";

    const h=info.days[day.key];
    cell.classList.toggle("offday",h===0);
    cell.classList.toggle("shortday",h===7);
    const awayToday=onLeave(day.key);
    cell.classList.toggle("away",!!awayToday);
    if(!awayToday && h===7) number.append(" · 7ч");
    cell.title=day.key+" · "+(h==null?"Нет нормы":h?h+" ч":"Выходной");
    if(awayToday){
      cell.title=day.key+" · Отпуск";
      number.append(" ☀");
      cell.setAttribute("aria-label",cell.title);
    }
    if(state?.breaks?.[day.key]){
      cell.tabIndex=0; cell.setAttribute("role","button");
      cell.onclick=()=>editBreak(day.key);
      cell.onkeydown=e=>{if(["Enter"," "].includes(e.key)){e.preventDefault();cell.click();}};
    }
    if(day.seconds) cell.style.setProperty("--load",Math.min(100,day.seconds/((h||8)*36))+"%");
    cell.append(number, total);
    return cell;
  }));
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  state = await response.json();
  state.receivedAt = Date.now();

  render({preserveEditor:true});
}

async function refresh() {
  await request("/api/data");
}

startBtn.addEventListener("click", async () => {
  await request("/api/start", {
    method: "POST",
    body: JSON.stringify({ note: noteInput.value }),
  });
  noteInput.value = "";
});

stopBtn.addEventListener("click", async () => {
  await request("/api/stop", { method: "POST" });
});

refreshBtn.addEventListener("click", refresh);

prevMonthBtn.addEventListener("click", () => {
  visibleMonth.setMonth(visibleMonth.getMonth() - 1);
  render();
});

todayMonthBtn.addEventListener("click", () => {
  visibleMonth = new Date();
  visibleMonth.setDate(1);
  visibleMonth.setHours(0, 0, 0, 0);
  render();
});

nextMonthBtn.addEventListener("click", () => {
  visibleMonth.setMonth(visibleMonth.getMonth() + 1);
  render();
});

if (window.__INITIAL_STATE__) {
  state = { ...window.__INITIAL_STATE__, receivedAt: Date.now() };

  render();
}

refresh().catch(() => {
  statusEl.textContent = "ошибка";
  currentNote.textContent = "API недоступен";
});

setInterval(() => render({ preserveEditor: true }), 1000);
setInterval(() => { if (editingSessionId === null && !document.hidden) refresh().catch(()=>statusEl.textContent="Нет связи"); }, 15000);
