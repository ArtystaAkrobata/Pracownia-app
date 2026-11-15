'use strict';

/**
 * Etap 11 MANU — testy regresyjne. Uruchom:
 *   node --test tests/regression.test.cjs
 * Bez bibliotek zewnętrznych i bez dostępu do prawdziwych danych.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const appSource = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const injectPoint = /init\(\);\s*\}\)\(\);\s*$/;
assert.match(appSource, injectPoint, 'Nie udało się znaleźć końca aplikacji MANU');

function boot(snapshot = {version: 18, projects: [], tasks: []}) {
  const alerts = [];
  const callbacks = {};
  const nodes = {};
  const persisted = new Map();
  let rejectWrites = false;
  let seq = 0;
  const document = {
    querySelector: selector => nodes[selector] || null,
    querySelectorAll: () => [],
    visibilityState: 'visible',
    getElementById: () => null,
    addEventListener: (name, fn, capture) => {
      (callbacks[name] ||= []).push({fn, capture});
    }
  };
  const window = {
    MANUCloud: {},
    MANUGallery: {},
    addEventListener: () => {},
    scrollTo: () => {}
  };
  const context = {
    window, document,
    crypto: {randomUUID: () => 'test-' + (++seq)},
    navigator: {onLine: true},
    location: {search: '', hash: '', protocol: 'https:'},
    setTimeout,clearTimeout,
    localStorage: {
      getItem: key => persisted.has(key) ? persisted.get(key) : null,
      removeItem: key=>persisted.delete(key),
      setItem: (key,value) => {
        if (rejectWrites) throw Error('Testowy błąd pamięci lokalnej');
        persisted.set(key, String(value));
      }
    },
    structuredClone,
    console,
    alert: message => alerts.push(String(message)),
    confirm: () => true,
    FormData: class {
      constructor(form) { this.fields = form.values || {}; }
      get(name) {
        return Object.hasOwn(this.fields, name) ? this.fields[name] : null;
      }
    }
  };
  const expose = [
    'const __MANU_REAL_MODAL = modal, __MANU_REAL_CLOSE = closeModal;',
    'globalThis.__MANU_TEST = {',
    ' demoSnapshot, beginDemo, endDemo, demoBanner, demoSettingsPage, notebookEdge, notebookWideLayout, settingsTileStart, settingsTileEnd, testerGuideMarkup, testerPrivacyMarkup, manuTesterInvite, manuTesterReport, pwaSettingsMarkup, compatPlatform, compatProbe, compatMarkup, compatPanel, compatRun, readProjectDraft, clearProjectDraft, getDemoStatus:()=>!!demoSession, securityAuditSnapshot, securityAuditMarkup, runSecurityAudit, settingsPage, normalize, normalizeQuotes, quoteForm, quotePreview, rememberQuotePreview, returnToQuotePreview, quoteCloneDraft, quoteLastIssuer, quoteDocument, quoteDocumentLabel, quoteDocumentStyle, quoteDocumentTerms, quoteTitleForDocumentType, quoteProjectItem, quoteClientFields, quoteCostHints, quoteProjectHintsMarkup, validateBackup, metrics, expenses, projectIncome, projectPaid, normalizeUiPreferences, updateUiPreferences, quickActionOrderMarkup, quickAccessMarkup, getUiPreferences: () => ({...uiPreferences,quickActions:[...uiPreferences.quickActions]}),',
    ' calendarEvents, smartAlertsData, plusDaysDate, localDay,',
    ' costCategoryData, profitabilityData, comparisonSelection, comparisonMetrics, paymentControlData, paymentControlRows, paymentControlPanel,',
    ' profitabilityResults, profitabilityPanel, projectDetail, events,',
    ' handleAction, handleSubmit, save, applyBackup, applyCloudSnapshot, onManuBack, initManuBackGuard, rememberManuPage, armManuProjectModalHistory, releaseManuProjectModalHistory, getProjectModalGuard:()=>manuProjectModalHistoryActive, useRealModalEffects:()=>{modal=__MANU_REAL_MODAL;closeModal=__MANU_REAL_CLOSE;}, getView:()=>view, getPageHistory:()=>[...manuPageHistory],',
    ' setBackGuardReady: value => {manuBackGuardReady=!!value;},',
    ' renderProjectGrid, renderClientList, renderTaskList, filteredProjects, filteredClients, filteredTasks, liveTimerRefresh,',
    ' getListVisible: () => ({...listVisible}),',
    ' setListSearch: (kind,query) => {if(kind==="projects")search=query;else if(kind==="clients")clientSearch=query;},',
    ' setListType: type => {filter=type;},',
    ' setTaskFilter: type => {taskFilter=type;},',
    ' waitForWrites: () => writeQueue,',
    ' storageState: () => ({storageBlocked, pendingWrites, saveStatus}),',
    ' useLocalStorage: () => {dbAvailable=false;},',
    ' switchWorkspace, workspaceKey, readRecovery, isWorkspaceEmpty:()=>!hasStoredSnapshot,',
    ' failRender: () => {render=()=>{throw Error("Testowy błąd interfejsu")};},',
    ' setPendingBackup: raw => {pendingBackup={snapshot:normalize(raw),mode:"restore",filename:"test.json"};},',
    ' setState: raw => { state = normalize(raw); },',
    ' getState: () => state,',
    ' opened: (id,key) => detailSectionStates.get(id)?.has(key),',
    ' stubEffects: () => {',
    '  afterDataChange = (message,detailId) => { globalThis.__lastChange = {message,detailId}; };',
    '  closeModal = () => {};',
    '  toast = () => {};',
    '  render = () => {};',
    '  modal = (title,body,opts) => { globalThis.__lastModal={title,body,opts}; };',
    ' }',
    '};',
    '})();'
  ].join('\n');
  const modified = appSource.replace(injectPoint, expose);
  vm.runInNewContext(modified, context, {filename: 'app.js', timeout: 3000});
  const api = context.__MANU_TEST;
  api.setState(snapshot);
  api.stubEffects();
  return {api, alerts, callbacks, context, nodes, document, persisted,
    rejectWrites: value => {rejectWrites=!!value;} };
}

const job = (id, extra = {}) => ({
  id, title: 'Lustro ' + id, type: 'Zlecenie', status: 'Planowane',
  price: 500, paid: 0, hours: 5, expenses: [], ...extra
});

test('Migracja danych: klient warsztatu pozostaje oddzielony od organizatora', () => {
  const {api} = boot({
    version: 17, tasks: [], projects: [
      {id: 'w1', title: 'Hobbit', type: 'Warsztat',
       client: 'Kali', organizer: 'Adam', participantFee: 200, participants: []}
    ]
  });
  const p = api.getState().projects[0];
  assert.equal(api.getState().version, 18);
  assert.equal(p.client, 'Kali');
  assert.equal(p.organizer, 'Adam');
  assert.equal(p.type, 'Warsztat');
});

test('Kopie JSON: kompatybilność starszej wersji i odrzucanie niewłaściwej', () => {
  const {api} = boot();
  assert.equal(api.validateBackup({version: 17, projects: [], tasks: []}).version, 18);
  assert.throws(() => api.validateBackup({version: 999, projects: [], tasks: []}));
  assert.throws(() => api.validateBackup({version: 18, projects: [null], tasks: []}));
  assert.throws(() => api.validateBackup({version: 18, projects: [], tasks: [], reminders: 'błąd'}));
});

test('Finanse: rzeczywisty koszt dojazdu zastępuje oszacowanie', () => {
  const {api} = boot({version: 18, tasks: [], projects: [
    job('a', {
      transportType: 'car', travelMode: 'fuel',
      travelKm: 100, fuelConsumption: 6, fuelPrice: 5,
      expenses: [{id:'e1', title:'Folia', amount: 50, category:'materialy'}]
    }),
    job('b', {
      transportType: 'car', travelMode: 'fuel',
      travelKm: 100, fuelConsumption: 6, fuelPrice: 5,
      expenses: [{id:'e2', title:'Transport', amount: 45, category:'dojazd'}]
    })
  ]});
  const [a,b] = api.getState().projects;
  assert.equal(api.expenses(a), 80);
  assert.equal(api.expenses(b), 45);
  assert.equal(api.metrics().cost, 125);
});

test('Warsztaty: suma z potwierdzonych miejsc, bez listy rezerwowej', () => {
  const {api} = boot({version: 18, tasks: [], projects: [
    {id:'w1', title:'Gotyk', type:'Warsztat', status:'W trakcie',
     financeMode:'participants', participantFee: 200, participants: [
       {id:'p1', name:'Pierwszy', fee:200, paidAmount:50, bookingStatus:'confirmed'},
       {id:'p2', name:'Rezerwowy', fee:300, bookingStatus:'waitlist'}
     ], expenses:[]}
  ]});
  const p = api.getState().projects[0];
  assert.equal(api.projectIncome(p), 200);
  assert.equal(api.projectPaid(p), 50);
});

test('Struktura kosztów: suma kategorii = koszty w Finansach', () => {
  const {api} = boot({version: 18, tasks: [], projects: [
    job('a', {expenses:[{id:'m', title:'Farba', amount:80, category:'materialy'}]}),
    job('b', {expenses:[{id:'s', title:'Zlecenie podwykonawcy', amount:40, category:'uslugi'}]}),
    job('c', {status:'Anulowane', expenses:[{id:'x', title:'Nie liczyć', amount:500, category:'materialy'}]})
  ]});
  const data = api.costCategoryData();
  const totalCategories = data.categories.reduce((n,row) => n+row.amount, 0);
  assert.equal(data.projects.length, 2);
  assert.equal(data.total, 120);
  assert.equal(totalCategories, api.metrics().cost);
});

test('Porównywarka: godziny nieznane nie są liczone jako zero', () => {
  const {api} = boot({version:18, tasks:[], projects: [
    job('a', {hours:0}),
    job('b', {hours:10,price:400,
      expenses:[{id:'e',title:'Koszt',amount:100,category:'inne'}]})
  ]});
  const [a,b] = api.getState().projects;
  assert.equal(api.comparisonMetrics(a).hourly, null);
  assert.equal(api.comparisonMetrics(b).hourly, 30);
  assert.notEqual(api.comparisonSelection().left.id, api.comparisonSelection().right.id);
});

test('Terminy: wykonane zadania nie generują inteligentnych alertów', () => {
  const {api} = boot();
  const today = api.localDay();
  const tomorrow = api.plusDaysDate(today,1);
  api.setState({version: 18, projects: [], tasks: [
    {id:'pending',title:'Przygotuj materiały',due:tomorrow,done:false},
    {id:'done',title:'Gotowe',due:today,done:true}
  ]});
  const list = api.smartAlertsData(today);
  assert.equal(list.filter(x=>x.taskId==='pending').length, 1);
  assert.equal(list.filter(x=>x.taskId==='done').length, 0);
});

test('Zadania: limit rekordów i błędne powiązanie projektu nie psują danych', () => {
  const {api,alerts} = boot();
  api.getState().tasks = Array.from({length:25000},(_,i)=>({
    id:'t'+i,title:'Pozycja '+i,projectId:'',done:false,due:''
  }));
  api.handleSubmit({id:'task-form',dataset:{id:'',returnProject:''},
    values:{title:'Nowe',due:'',projectId:''}});
  assert.equal(api.getState().tasks.length, 25000);
  assert.match(alerts.at(-1), /limit 25 000/i);
  api.getState().tasks = [];
  api.handleSubmit({id:'task-form',dataset:{id:'',returnProject:''},
    values:{title:'Nowe',due:'',projectId:'projekt-nieistniejący'}});
  assert.equal(api.getState().tasks.length, 0);
  assert.match(alerts.at(-1), /już nie istnieje/);
});

test('Usunięcie projektu: zadania i przypomnienia zachowują treść, ale tracą powiązanie', () => {
  const {api} = boot({version:18,
    projects:[job('a'),job('b')],
    tasks:[{id:'t',title:'Materiały',projectId:'a',done:false}],
    reminders:[{id:'r',title:'Oddaj',date:'2026-12-01',projectId:'a'}]
  });
  api.handleAction({dataset:{action:'delete-project',id:'a'}});
  assert.equal(api.getState().projects.length, 1);
  assert.equal(api.getState().tasks[0].title, 'Materiały');
  assert.equal(api.getState().tasks[0].projectId, '');
  assert.equal(api.getState().reminders[0].title, 'Oddaj');
  assert.equal(api.getState().reminders[0].projectId, '');
});

test('Zwinięte sekcje: stan otwarcia projektu jest zachowywany', () => {
  const {api, callbacks} = boot({version:18,projects:[job('a')],tasks:[]});
  api.events();
  const toggle = callbacks.toggle[0];
  assert.equal(toggle.capture, true);
  toggle.fn({target:{isConnected:true,
    matches:selector=>selector==='details.manu-detail-fold',
    dataset:{project:'a',section:'finance'},open:true}});
  assert.equal(api.opened('a','finance'), true);
  api.projectDetail('a');
  assert.match(api.profitabilityPanel(), /profitability-panel/);
  assert.match(api.getState().projects[0].title, /Lustro/);
});

test('PWA: wersje plików i cache są spójne', () => {
  const index = fs.readFileSync(path.join(ROOT, 'index.html'),'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'service-worker.js'),'utf8');
  const version = appSource.match(/const APP_VERSION='([^']+)'/)[1];
  assert.ok(index.includes('app.js?v='+version));
  assert.ok(index.includes('styles.css?v='+version));
  assert.ok(sw.includes('manu-app-v'+version));
  assert.ok(sw.includes('app.js?v='+version));
});


test('Zapis lokalny: kolejka zapisów i punkt przywracania mają poprawną treść', async () => {
  const {api, persisted} = boot({version:18, projects:[job('pierwsza')], tasks:[]});
  api.useLocalStorage();
  assert.equal(await api.save(), true);
  const one = JSON.parse(persisted.get('snapshot:guest-v2'));
  assert.equal(one.projects[0].id, 'pierwsza');
  api.getState().projects.push(job('druga'));
  assert.equal(await api.save(), true);
  const second = JSON.parse(persisted.get('snapshot:guest-v2'));
  const previous = JSON.parse(persisted.get('safety-previous-v1:guest-v2'));
  assert.equal(second.projects.length, 2);
  assert.equal(previous.projects.length, 1);
  assert.equal(api.getState().lastSaved, second.lastSaved);
});

test('Błąd zapisu: MANU nie nadpisuje poprzedniej kopii i blokuje kolejne zapisy', async () => {
  const {api, persisted, rejectWrites} = boot({version:18, projects:[job('a')], tasks:[]});
  api.useLocalStorage();
  assert.equal(await api.save(), true);
  const original = persisted.get('snapshot:guest-v2');
  api.getState().projects.push(job('b'));
  rejectWrites(true);
  assert.equal(await api.save(), false);
  assert.equal(api.storageState().storageBlocked, true);
  assert.equal(persisted.get('snapshot:guest-v2'), original);
  assert.equal(await api.save(), false);
  assert.equal(persisted.get('snapshot:guest-v2'), original);
  rejectWrites(false);
});

test('Chmura: niepoprawna kopia jest odrzucana bez zmiany lokalnych danych', async () => {
  const {api, persisted} = boot({version:18, projects:[job('lokalna')], tasks:[]});
  api.useLocalStorage();
  await api.save();
  const before = persisted.get('snapshot:guest-v2');
  await assert.rejects(api.applyCloudSnapshot({version:18,projects:'błąd',tasks:[]}));
  assert.equal(api.getState().projects[0].id, 'lokalna');
  assert.equal(persisted.get('snapshot:guest-v2'), before);
});

test('Chmura: poprawny import zapisuje dane, poprzednią wersję i ten sam znacznik czasu', async () => {
  const {api, persisted} = boot({version:18, projects:[job('lokalna')], tasks:[]});
  api.useLocalStorage();
  await api.save();
  const imported={version:18,projects:[job('chmurowa')],tasks:[]};
  assert.equal(await api.applyCloudSnapshot(imported), true);
  const persistedMain=JSON.parse(persisted.get('snapshot:guest-v2'));
  const persistedOld=JSON.parse(persisted.get('safety-previous-v1:guest-v2'));
  assert.equal(api.getState().projects[0].id, 'chmurowa');
  assert.equal(persistedMain.projects[0].id, 'chmurowa');
  assert.equal(persistedOld.projects[0].id, 'lokalna');
  assert.equal(api.getState().lastSaved, persistedMain.lastSaved);
});

test('Chmura: błąd zapisu nie może zastąpić danych widocznych w aplikacji', async () => {
  const {api, persisted, rejectWrites} = boot({version:18, projects:[job('bezpieczna')], tasks:[]});
  api.useLocalStorage();
  await api.save();
  const before = persisted.get('snapshot:guest-v2');
  rejectWrites(true);
  assert.equal(await api.applyCloudSnapshot({version:18,projects:[job('zdalna')],tasks:[]}), false);
  assert.equal(api.getState().projects[0].id, 'bezpieczna');
  assert.equal(persisted.get('snapshot:guest-v2'), before);
  assert.equal(api.storageState().storageBlocked, true);
});

test('Przywrócenie JSON: ostatni zapis w stanie zgadza się z danymi na urządzeniu', async () => {
  const {api, persisted} = boot({version:18, projects:[job('przed')], tasks:[]});
  api.useLocalStorage();
  await api.save();
  api.setPendingBackup({version:18, projects:[job('przywrocona')], tasks:[]});
  await api.applyBackup();
  const saved=JSON.parse(persisted.get('snapshot:guest-v2'));
  assert.equal(api.getState().projects[0].id, 'przywrocona');
  assert.equal(saved.projects[0].id, 'przywrocona');
  assert.equal(api.getState().lastSaved, saved.lastSaved);
});


test('Zapis: błąd powiadomienia chmury nie unieważnia poprawnego zapisu lokalnego', async () => {
  const {api,context,persisted} = boot({version:18,projects:[job('lokalna')],tasks:[]});
  api.useLocalStorage();
  context.window.MANUCloud.localSaved = () => {throw Error('Chmura tymczasowo niedostępna');};
  assert.equal(await api.save(), true);
  assert.equal(api.storageState().storageBlocked, false);
  assert.equal(JSON.parse(persisted.get('snapshot:guest-v2')).projects[0].id, 'lokalna');
});

test('Chmura: błąd odświeżenia ekranu nie cofa poprawnie zapisanych danych', async () => {
  const {api,persisted} = boot({version:18,projects:[job('przed')],tasks:[]});
  api.useLocalStorage();
  await api.save();
  api.failRender();
  assert.equal(await api.applyCloudSnapshot({version:18,projects:[job('po')],tasks:[]}), true);
  assert.equal(api.getState().projects[0].id, 'po');
  assert.equal(JSON.parse(persisted.get('snapshot:guest-v2')).projects[0].id, 'po');
  assert.equal(api.storageState().storageBlocked, false);
});


test('Mobile: duża lista projektów ładuje pierwszych 40, ale przeszukuje całą bazę', () => {
  const projects = Array.from({length:150},(_,i)=>job('p'+String(i).padStart(3,'0'),{
    title:i===149?'Projekt unikalny':'Zlecenie '+i,
    createdAt:'2026-11-03T10:00:00Z'
  }));
  const {api} = boot({version:18,projects,tasks:[]});
  let first=api.renderProjectGrid();
  assert.equal((first.match(/class="project-card"/g)||[]).length, 40);
  assert.match(first, /Pokaż kolejne 40/);
  assert.doesNotMatch(first, /Projekt unikalny/);
  api.setListSearch('projects','Projekt unikalny');
  const found=api.renderProjectGrid();
  assert.match(found,/Projekt unikalny/);
  assert.equal((found.match(/class="project-card"/g)||[]).length,1);
});

test('Mobile: doładowanie projektów dokleja elementy bez nadpisywania poprzednich', () => {
  const projects=Array.from({length:92},(_,i)=>job('p'+String(i).padStart(3,'0')));
  const {api,nodes} = boot({version:18,projects,tasks:[]});
  const initial=api.renderProjectGrid();
  let inserted='',removed=false;
  const footer={insertAdjacentHTML:(position,html)=>{assert.equal(position,'afterend');inserted=html;},remove:()=>{removed=true}};
  const container={querySelector:selector=>selector==='.manu-list-more'?footer:null};
  nodes['#project-list']=container;
  api.handleAction({dataset:{action:'list-more',list:'projects'}});
  assert.equal(api.getListVisible().projects,80);
  assert.equal((inserted.match(/class="project-card"/g)||[]).length,40);
  assert.ok(removed);
  assert.match(inserted,/Pokaż kolejne 12/);
  assert.equal((initial.match(/class="project-card"/g)||[]).length,40);
  const ids=html=>[...html.matchAll(/<article class="project-card" data-action="open-project" data-id="([^"]+)"/g)].map(match=>match[1]);
  const firstIds=new Set(ids(initial));
  assert.equal(ids(inserted).filter(id=>firstIds.has(id)).length,0);
});

test('Mobile: lista klientów pokazuje 40 kart, liczy wartości bez podwójnych przebiegów', () => {
  const clients=Array.from({length:120},(_,i)=>({
    id:'client'+i,name:'Klient '+String(i).padStart(3,'0')
  }));
  const projects=[
    job('a',{clientId:'client0',price:300}),
    job('b',{clientId:'client0',price:400}),
    job('c',{clientId:'client0',price:999,status:'Anulowane'})
  ];
  const {api}=boot({version:18,projects,tasks:[],clients});
  const markup=api.renderClientList();
  assert.equal((markup.match(/class="crm-client-card"/g)||[]).length,40);
  assert.match(markup,/Pokaż kolejne 40/);
  assert.match(markup,/3 projektów/);
  assert.match(markup,/700/);
  api.setListSearch('clients','Klient 119');
  const last=api.renderClientList();
  assert.match(last,/Klient 119/);
  assert.equal((last.match(/class="crm-client-card"/g)||[]).length,1);
});

test('Mobile: filtrowanie dużej listy zadań zachowuje kolejne strony', () => {
  const tasks=Array.from({length:130},(_,i)=>({
    id:'t'+i,title:'Zadanie '+i,done:i===0,projectId:'',due:''
  }));
  const {api}=boot({version:18,projects:[],tasks});
  let markup=api.renderTaskList();
  assert.equal((markup.match(/class="task-row"/g)||[]).length,40);
  assert.match(markup,/Pokaż kolejne 40/);
  assert.doesNotMatch(markup,/Zadanie 0</);
  api.setTaskFilter('done');
  markup=api.renderTaskList();
  assert.equal((markup.match(/class="task-row"/g)||[]).length,1);
  api.setTaskFilter('all');
  markup=api.renderTaskList();
  assert.equal((markup.match(/class="task-row"/g)||[]).length,40);
});

test('Mobile: stoper nie odświeża DOM w tle i aktualizuje tylko widoczne elementy', () => {
  const startedAt=new Date(Date.now()-11000).toISOString();
  const {api,document}=boot({version:18,projects:[
    job('a',{timer:{startedAt,seconds:0}}),
    job('b',{timer:{startedAt:'',seconds:0}})
  ],tasks:[]});
  let scans=0,updated='';
  document.querySelectorAll=()=>{
    scans++;
    return [{dataset:{timerValue:'a'},set textContent(value){updated=value;}}];
  };
  document.visibilityState='hidden';
  api.liveTimerRefresh();
  assert.equal(scans,0);
  document.visibilityState='visible';
  api.liveTimerRefresh();
  assert.equal(scans,1);
  assert.ok(updated.length>0);
});


test('Mobile: filtr zadań aktualizuje tylko listę bez przewijania i zmiany karty', () => {
  const {api,nodes,context} = boot({version:18,projects:[],tasks:[
    {id:'a',title:'Zadanie otwarte',done:false},
    {id:'b',title:'Zadanie zakończone',done:true}
  ]});
  let html='';
  nodes['#task-list']={set innerHTML(value){html=value;}};
  context.window.scrollTo=()=>{throw Error('Nie wolno przewijać strony');};
  api.handleAction({dataset:{action:'task-filter',filter:'done'}});
  assert.match(html,/Zadanie zakończone/);
  assert.doesNotMatch(html,/Zadanie otwarte/);
  assert.equal(api.getListVisible().tasks,40);
});

test('Mobile: zmiana filtra typu projektów nie przebudowuje całego notesu', () => {
  const {api,nodes,callbacks,context} = boot({version:18,projects:[
    job('z',{title:'Lustro tylko zlecenie'}),
    {id:'w',title:'Hobbit tylko warsztat',type:'Warsztat',status:'Planowane',expenses:[]}
  ],tasks:[]});
  let html='';
  nodes['#project-list']={set innerHTML(value){html=value;}};
  context.window.scrollTo=()=>{throw Error('Nie wolno przewijać strony');};
  api.events();
  callbacks.change[0].fn({target:{id:'project-filter',value:'Warsztat',matches:()=>false}});
  assert.match(html,/Hobbit tylko warsztat/);
  assert.doesNotMatch(html,/Lustro tylko zlecenie/);
  assert.equal(api.getListVisible().projects,40);
});


test('Personalizacja: skróty są filtrowane, unikalne i ograniczone do trzech', () => {
  const {api}=boot();
  const prefs=api.normalizeUiPreferences({
    quickActions:['new-project','new-project','invalid','new-task','quote-new','client-new']
  });
  assert.equal(JSON.stringify(prefs.quickActions),JSON.stringify(['new-project','new-task','quote-new']));
  assert.match(api.quickActionOrderMarkup(),/Nowe zadanie/);
});

test('Personalizacja: przesuwanie skrótu zmienia kolejność bez przewijania strony', () => {
  const {api,context,nodes,persisted}=boot();
  let markup='';
  nodes['.manu-quick-order']={set innerHTML(value){markup=value;}};
  context.window.scrollTo=()=>{throw Error('Nie wolno przewijać strony');};
  api.handleAction({dataset:{action:'ui-quick-move',id:'quote-new',direction:'up'}});
  assert.equal(JSON.stringify(api.getUiPreferences().quickActions),JSON.stringify(['quote-new','new-task']));
  assert.match(markup,/Nowa wycena/);
  const first=api.quickAccessMarkup();
  assert.ok(first.indexOf('Nowa wycena')<first.indexOf('Nowe zadanie'));
  assert.equal(JSON.parse(persisted.get('manu-ui-preferences-v1')).quickActions[0],'quote-new');
  api.handleAction({dataset:{action:'ui-quick-move',id:'quote-new',direction:'up'}});
  assert.equal(JSON.stringify(api.getUiPreferences().quickActions),JSON.stringify(['quote-new','new-task']));
});

test('Personalizacja: ukrycie wszystkich skrótów ukrywa pasek Start', () => {
  const {api}=boot();
  assert.equal(api.updateUiPreferences({quickActions:[]}),true);
  assert.equal(api.quickAccessMarkup(),'');
  assert.match(api.quickActionOrderMarkup(),/Zaznacz przynajmniej jeden skrót/);
});


test('Etap 15.1: oferta z projektu zachowuje wartość, kosztów nie dodaje do ceny', () => {
  const {api,context}=boot({version:18, projects:[
    job('p1',{title:'Lustro GKS 50 cm',price:600,quantity:2,estimatedMaterials:90,
      expenses:[{id:'e1',title:'Taśma i folia',amount:30,category:'materialy'}]})
  ],tasks:[]});
  const p=api.getState().projects[0];
  const item=api.quoteProjectItem(p);
  assert.equal(item.quantity,2);
  assert.equal(item.unitPrice,300);
  const hints=api.quoteCostHints(p);
  assert.equal(hints.length,1);
  assert.equal(hints[0].cost,30);
  assert.equal(hints[0].unitPrice,undefined,'Koszt nie może być ceną sprzedaży');
  api.quoteForm('p1');
  const markup=context.__lastModal.body;
  assert.match(markup,/Asystent wyceny/);
  assert.match(markup,/quote-fill-project/);
  assert.match(markup,/Taśma i folia/);
  assert.match(markup,/name="clientAddress"/);
  assert.match(markup,/name="clientContact"/);
  assert.equal(p.price,600);
  assert.equal(p.expenses[0].amount,30);
});

test('Etap 15.1: kontakt klienta można skopiować, a dawną wycenę nadal odczytać', () => {
  const {api}=boot({version:18,projects:[],tasks:[]});
  const contact=api.quoteClientFields({name:'Kowalski',company:'Studio Art',email:'a@example.test',phone:'500 200 300',address:'Łęczna'});
  assert.equal(contact.client,'Studio Art — Kowalski');
  assert.match(contact.clientContact,/a@example.test/);
  assert.equal(contact.clientAddress,'Łęczna');
  const legacy=api.normalizeQuotes([{
    id:'old',number:'MANU-2026-001',title:'Oferta',issued:'2026-11-01',
    client:'Odbiorca',items:[{description:'Praca',quantity:1,unit:'szt.',unitPrice:100}]
  }])[0];
  assert.equal(legacy.clientContact,'');
  assert.equal(legacy.clientAddress,'');
  assert.match(api.quoteDocument(legacy),/WARTOŚĆ WYCENY/);
});

test('Etap 15.1: podpowiedź kosztu jest bezpiecznie kodowana i nie zmienia wyceny', () => {
  const {api}=boot({version:18,projects:[],tasks:[]});
  const project=job('safe',{expenses:[{title:'<img src=x onerror=alert(1)>',amount:55,category:'materialy'}]});
  const source=api.quoteProjectHintsMarkup(project);
  assert.doesNotMatch(source,/<img src=x/);
  assert.match(source,/&lt;img/);
  assert.match(source,/koszt: 55/);
  const quote={number:'MANU-2026-007',title:'Wycena',issued:'2026-11-04',client:'Klient',
    clientContact:'a@example.test',clientAddress:'Adres 5',items:[{description:'Grawer',quantity:1,unit:'szt.',unitPrice:200}],discount:0};
  const doc=api.quoteDocument(quote);
  assert.match(doc,/a@example.test/);
  assert.match(doc,/Adres 5/);
  assert.match(doc,/200/);
});


test('Etap 15.2: wcześniejsza wycena zachowuje format i dotychczasowe pola', () => {
 const {api}=boot({version:18,projects:[],tasks:[]});
 const old=api.normalizeQuotes([{
  id:'legacy',number:'MANU-2026-002',issued:'2026-10-20',title:'Lustro',
  items:[{description:'Matowienie',quantity:1,unit:'szt.',unitPrice:450}]
 }])[0];
 assert.equal(old.documentType,'quote');
 assert.equal(old.documentStyle,'classic');
 assert.equal(old.introduction,'');
 assert.equal(old.deliveryTerms,'');
 assert.equal(old.paymentTerms,'');
 const html=api.quoteDocument(old);
 assert.match(html,/WARTOŚĆ WYCENY/);
 assert.match(html,/class="quote-document quote-document--classic"/);
 assert.doesNotMatch(html,/quote-doc-terms/);
 assert.doesNotMatch(html,/quote-doc-intro/);
});

test('Etap 15.2: oferta cenowa ma sekcje warunków i wariant minimalistyczny', () => {
 const {api}=boot({version:18,projects:[],tasks:[]});
 const raw={
  id:'offer',number:'MANU-2026-003',issued:'2026-11-04',title:'Oferta dla studia',
  documentType:'offer',documentStyle:'minimal',
  introduction:'Projekt i przygotowanie lustra.',
  deliveryTerms:'Do 14 dni po akceptacji',paymentTerms:'Przelew po odbiorze',
  items:[{description:'Lustro Ø50',quantity:2,unit:'szt.',unitPrice:250}]
 };
 const q=api.normalizeQuotes([raw])[0];
 assert.equal(api.quoteDocumentLabel(q),'OFERTA CENOWA');
 assert.equal(api.quoteDocumentStyle(q),'minimal');
 const html=api.quoteDocument(q);
 assert.match(html,/quote-document--minimal/);
 assert.match(html,/OFERTA CENOWA/);
 assert.match(html,/WARTOŚĆ OFERTY/);
 assert.match(html,/Opis propozycji/);
 assert.match(html,/Termin realizacji/);
 assert.match(html,/Warunki płatności/);
 assert.match(html,/Do 14 dni po akceptacji/);
 assert.match(html,/Przelew po odbiorze/);
 assert.match(html,/500/);
 assert.doesNotMatch(html,/WARTOŚĆ WYCENY/);
});

test('Etap 15.2: treść dokumentu nie pozwala wstrzyknąć HTML', () => {
 const {api,context}=boot({version:18,projects:[],tasks:[]});
 const q=api.normalizeQuotes([{
  id:'x',number:'MANU-2026-004',issued:'2026-11-04',title:'Test',
  documentType:'offer',documentStyle:'minimal',
  introduction:'<img src=x onerror=alert(1)>',
  paymentTerms:'<script>bad()</script>',
  items:[{description:'Usługa',quantity:1,unit:'szt.',unitPrice:100}]
 }])[0];
 const html=api.quoteDocument(q);
 assert.doesNotMatch(html,/<img src=x/);
 assert.doesNotMatch(html,/<script>/);
 assert.match(html,/&lt;img/);
 assert.match(html,/&lt;script&gt;/);
 api.getState().quotes=[q];
 api.quoteForm('',q.id);
 assert.match(context.__lastModal.body,/name="documentType"/);
 assert.match(context.__lastModal.body,/name="documentStyle"/);
 assert.match(context.__lastModal.body,/name="introduction"/);
 assert.match(context.__lastModal.body,/name="deliveryTerms"/);
 assert.match(context.__lastModal.body,/name="paymentTerms"/);
});

test('Etap 15.2: błędne typy i style dokumentów przywracają wartości bezpieczne', () => {
 const {api}=boot({version:18,projects:[],tasks:[]});
 const q=api.normalizeQuotes([{documentType:'other',documentStyle:'other',
  introduction:'A'.repeat(1200),deliveryTerms:'B'.repeat(400),paymentTerms:'C'.repeat(500)}])[0];
 assert.equal(q.documentType,'quote');
 assert.equal(q.documentStyle,'classic');
 assert.equal(q.introduction.length,1000);
 assert.equal(q.deliveryTerms.length,360);
 assert.equal(q.paymentTerms.length,360);
});

test('Etap 15.2: zmiana rodzaju dokumentu dostosowuje tylko domyślne tytuły', () => {
 const {api}=boot({version:18,projects:[],tasks:[]});
 assert.equal(api.quoteTitleForDocumentType('Nowa wycena','offer'),'Oferta cenowa');
 assert.equal(api.quoteTitleForDocumentType('Wycena — Lustro','offer'),'Oferta — Lustro');
 assert.equal(api.quoteTitleForDocumentType('Oferta cenowa','quote'),'Nowa wycena');
 assert.equal(api.quoteTitleForDocumentType('Oferta — Lustro','quote'),'Wycena — Lustro');
 assert.equal(api.quoteTitleForDocumentType('Mój indywidualny tytuł','offer'),'Mój indywidualny tytuł');
});


test('Etap 15.3: termin i status zaległości uwzględniają daty oraz nie obejmują anulowanych', () => {
 const {api}=boot({version:18,tasks:[],projects:[
  job('late',{price:400,paid:100,paymentDue:'2026-11-03',payments:[{date:'2026-11-01',kind:'zaliczka',amount:50}]}),
  job('today',{price:200,paid:0,paymentDue:'2026-11-04'}),
  job('soon',{price:120,paid:0,paymentDue:'2026-11-10'}),
  job('later',{price:150,paid:0,paymentDue:'2026-11-17'}),
  job('undated',{price:80,paid:0}),
  job('paid',{price:100,paid:100,paymentDue:'2026-11-01'}),
  job('cancelled',{price:999,paid:0,status:'Anulowane',paymentDue:'2026-11-01'})
 ]});
 const d=api.paymentControlData('2026-11-04');
 assert.equal(d.rows.length,5);
 assert.equal(d.rows.map(x=>x.status).join(','),'late,today,soon,later,none');
 assert.equal(d.rows[0].unpaid,250);
 assert.equal(d.overdue,250);
 assert.equal(d.advance,50);
 assert.equal(d.remaining,800);
 assert.equal(d.received,250);
 assert.doesNotMatch(api.paymentControlRows('late'),/Lustro cancelled/);
});

test('Etap 15.3: zaliczki warsztatu pochodzą tylko od potwierdzonych uczestników', () => {
 const {api}=boot({version:18,tasks:[],projects:[{
  id:'w',title:'Warsztaty gotyku',type:'Warsztat',financeMode:'participants',
  paymentDue:'2026-11-06',status:'Planowane',price:1000,paid:900,
  payments:[{amount:700,kind:'zaliczka',date:'2026-11-01'}],
  participants:[
   {id:'a',name:'Anna',fee:300,paidAmount:50,bookingStatus:'confirmed',
    payments:[{amount:100,kind:'zaliczka',date:'2026-11-02'}]},
   {id:'b',name:'Bartek',fee:200,paidAmount:0,bookingStatus:'confirmed',
    payments:[{amount:60,kind:'wplata',date:'2026-11-02'}]},
   {id:'c',name:'Rezerwa',fee:999,paidAmount:0,bookingStatus:'waitlist',
    payments:[{amount:900,kind:'zaliczka',date:'2026-11-02'}]}
  ]}]});
 const d=api.paymentControlData('2026-11-04');
 assert.equal(d.rows.length,1);
 assert.equal(d.rows[0].participantsMode,true);
 assert.equal(d.rows[0].paid,210);
 assert.equal(d.rows[0].unpaid,290);
 assert.equal(d.advance,100);
 assert.equal(d.rows[0].status,'soon');
 const markup=api.paymentControlRows();
 assert.match(markup,/Uczestnicy i wpłaty/);
 assert.doesNotMatch(markup,/Dodaj wpłatę/);
});

test('Etap 15.3: filtrowanie listy nie przewija strony ani nie zmienia danych', () => {
 const {api,callbacks,nodes,context}=boot({version:18,tasks:[],projects:[
  job('late',{paymentDue:'2026-11-03'}),
  job('nodat',{price:240})
 ]});
 let html='';
 nodes['#payment-control-results']={set innerHTML(next){html=next;}};
 context.window.scrollTo=()=>{throw Error('Lista nie może przewijać ekranu na górę')};
 api.events();
 const before=JSON.stringify(api.getState());
 callbacks.change[0].fn({target:{id:'payment-control-filter',value:'late'}});
 assert.match(html,/Pokaż kolejne|Nie ma należności|Po terminie/);
 assert.equal(JSON.stringify(api.getState()),before);
 assert.match(api.paymentControlPanel(),/Należności i zaliczki/);
});

test('Etap 15.3: panel koduje niebezpieczne nazwy i otwiera rozliczenie projektu', () => {
 const {api,context}=boot({version:18,tasks:[],projects:[
  job('x',{title:'<img src=x onerror=alert(1)>',paymentDue:'2026-11-01',price:50})
 ]});
 const markup=api.paymentControlRows('all');
 assert.match(markup,/&lt;img/);
 assert.doesNotMatch(markup,/<img src=x/);
 api.handleAction({dataset:{action:'payment-control-open',id:'x'}});
 assert.equal(api.opened('x','finance'),true);
 assert.match(context.__lastModal.body,/Finanse i koszty/);
});


test('Etap 15.4: kopia oferty dostaje nowy numer, dzisiejszą datę i czysty termin ważności', () => {
 const {api}=boot({version:18,tasks:[],projects:[job('project', {title:'Lustro'})],quotes:[{
  id:'original',number:'MANU-2026-001',projectId:'project',
  title:'Oferta — Lustro',issued:'2026-10-31',validUntil:'2026-11-01',
  client:'Klient A',clientContact:'a@example.test',issuer:'Pracownia',
  issuerContact:'kontakt',documentType:'offer',documentStyle:'minimal',
  introduction:'Propozycja',deliveryTerms:'14 dni',paymentTerms:'Przelew',
  notes:'Dodatkowe informacje',discount:25,
  items:[{id:'line-old',description:'Grawer',quantity:2,unit:'szt.',unitPrice:200}],
  createdAt:'2026-10-31T12:00:00.000Z'
 }]});
 const source=api.getState().quotes[0],before=JSON.stringify(api.getState());
 const clone=api.quoteCloneDraft(source);
 assert.equal(clone.title,source.title);
 assert.equal(clone.issued,api.localDay());
 assert.equal(clone.validUntil,'');
 assert.equal(clone.number,'MANU-2026-002');
 assert.equal(clone.projectId,'project');
 assert.equal(clone.clientContact,'a@example.test');
 assert.equal(clone.documentType,'offer');
 assert.equal(clone.documentStyle,'minimal');
 assert.equal(clone.discount,25);
 assert.equal(clone.items.length,1);
 assert.equal(clone.items[0].description,'Grawer');
 assert.notEqual(clone.items[0].id,source.items[0].id);
 assert.equal(clone.id,undefined);
 assert.equal(JSON.stringify(api.getState()),before);
});

test('Etap 15.4: powielenie otwiera niezapisaną kopię, nie edycję oryginału', () => {
 const {api,context}=boot({version:18,tasks:[],projects:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Oferta cenowa',issued:'2026-11-01',
  client:'Klient',issuer:'Artysta Akrobata',documentType:'offer',
  items:[{id:'i1',description:'Matowienie',quantity:1,unit:'szt.',unitPrice:450}]
 }]});
 const before=JSON.stringify(api.getState());
 api.handleAction({dataset:{action:'quote-clone',id:'q1'}});
 const body=context.__lastModal.body;
 assert.match(context.__lastModal.title,/Nowy dokument na podstawie/);
 assert.match(body,/data-quote=""/);
 assert.match(body,/Nowa kopia dokumentu/);
 assert.match(body,/MANU-2026-002/);
 assert.match(body,/Matowienie/);
 assert.match(body,/value="450"/);
 assert.match(body,/name="validUntil" type="date" value=""/);
 assert.equal(JSON.stringify(api.getState()),before);
 api.quotePreview('q1');
 assert.match(context.__lastModal.body,/Powiel dokument/);
 assert.match(context.__lastModal.body,/data-action="quote-clone"/);
});

test('Etap 15.4: osierocony projekt nie jest kopiowany jako błędne powiązanie', () => {
 const {api}=boot({version:18,tasks:[],projects:[],quotes:[{
  id:'q1',number:'MANU-2026-001',projectId:'removed',
  title:'Stara oferta',issued:'2026-11-01',
  items:[{id:'i1',description:'Grawer',quantity:1,unit:'szt.',unitPrice:100}]
 }]});
 const draft=api.quoteCloneDraft(api.getState().quotes[0]);
 assert.equal(draft.projectId,'');
});

test('Etap 15.4: ostatnie dane pracowni nie nadpisują klienta ani cen', () => {
 const {api,nodes,context}=boot({version:18,tasks:[],projects:[],quotes:[
  {id:'old',number:'MANU-2026-001',title:'Stare',
   issued:'2026-11-01',createdAt:'2026-11-01T12:00:00.000Z',
   issuer:'Stara pracownia',issuerContact:'stary kontakt',
   items:[{description:'Praca',quantity:1,unit:'szt.',unitPrice:250}]},
  {id:'new',number:'MANU-2026-002',title:'Nowe',
   issued:'2026-11-02',createdAt:'2026-11-02T12:00:00.000Z',
   issuer:'Nowa pracownia',issuerContact:'nowszy kontakt',
   items:[{description:'Praca',quantity:1,unit:'szt.',unitPrice:600}]}
 ]});
 const issuer={value:''},contact={value:''},client={value:'Klient testowy'};
 nodes['#quote-form']={querySelector:selector=>({
  '[name="issuer"]':issuer,'[name="issuerContact"]':contact,'[name="client"]':client
 })[selector]};
 context.window.scrollTo=()=>{throw Error('Nie przewijaj formularza do góry');};
 const before=JSON.stringify(api.getState());
 assert.equal(api.quoteLastIssuer().issuer,'Nowa pracownia');
 api.handleAction({dataset:{action:'quote-fill-issuer'}});
 assert.equal(issuer.value,'Nowa pracownia');
 assert.equal(contact.value,'nowszy kontakt');
 assert.equal(client.value,'Klient testowy');
 assert.equal(JSON.stringify(api.getState()),before);
});

test('MANU 3.23.1: przy czterech przyciskach podglądu Zamknij jest wyśrodkowany na telefonie', () => {
 const css=fs.readFileSync(path.join(ROOT,'styles.css'),'utf8');
 assert.ok(css.includes('.quote-preview-actions .btn:nth-child(4):last-child{'));
 assert.match(css,/\.quote-preview-actions \.btn:nth-child\(4\):last-child\{[\s\S]*?grid-column:1\/-1;[\s\S]*?justify-self:center;[\s\S]*?width:calc\(\(100% - 8px\)\/2\)/);
 const {api,context}=boot({version:18,projects:[],tasks:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Oferta',issued:'2026-11-04',
  items:[{description:'Projekt',quantity:1,unit:'szt.',unitPrice:200}]
 }]});
 api.quotePreview('q1');
 const body=context.__lastModal.body;
 assert.equal((body.match(/class="btn(?: secondary| ghost)?"/g)||[]).length,4);
 assert.ok(body.indexOf('Powiel dokument')<body.indexOf('Zamknij'));
});


test('MANU 3.23.2: z podglądu w Edytuj i Anuluj wracamy do tego samego podglądu bez utraty danych', () => {
 const {api,context,nodes}=boot({version:18,projects:[],tasks:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Oferta — lustro',client:'Klient',
  issued:'2026-11-04',items:[{description:'Lustro',quantity:1,unit:'szt.',unitPrice:450}]
 }]});
 const original=JSON.stringify(api.getState());
 const previousModal={scrollTop:160};
 nodes['.modal']=previousModal;
 nodes['.quote-preview-actions']={dataset:{quotePreview:'q1'}};
 api.quotePreview('q1');
 api.handleAction({dataset:{action:'quote-edit',id:'q1'}});
 assert.match(context.__lastModal.title,/Edytuj wycenę/);
 assert.match(context.__lastModal.body,/Wróć do podglądu/);
 nodes['#quote-form']={};
 nodes['.modal']={scrollTop:0};
 delete nodes['.quote-preview-actions'];
 api.handleAction({dataset:{action:'quote-cancel',project:''}});
 assert.match(context.__lastModal.title,/Wycena MANU-2026-001/);
 assert.match(context.__lastModal.body,/Podgląd|Drukuj \/ zapisz PDF/);
 assert.equal(nodes['.modal'].scrollTop,160);
 assert.equal(JSON.stringify(api.getState()),original);
});

test('MANU 3.23.2: Powiel otwiera szkic, a X wraca do oryginału zamiast zapisać kopię', () => {
 const {api,context,nodes}=boot({version:18,projects:[],tasks:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Oferta cenowa',documentType:'offer',
  issued:'2026-11-04',items:[{description:'Grawer',quantity:2,unit:'szt.',unitPrice:220}]
 }]});
 const original=JSON.stringify(api.getState());
 nodes['.modal']={scrollTop:74};
 nodes['.quote-preview-actions']={dataset:{quotePreview:'q1'}};
 api.handleAction({dataset:{action:'quote-clone',id:'q1'}});
 assert.match(context.__lastModal.body,/Wróć do podglądu/);
 assert.match(context.__lastModal.body,/data-quote=""/);
 nodes['#quote-form']={};
 nodes['.modal']={scrollTop:0};
 delete nodes['.quote-preview-actions'];
 api.handleAction({dataset:{action:'close'}});
 assert.match(context.__lastModal.title,/Oferta cenowa MANU-2026-001/);
 assert.equal(nodes['.modal'].scrollTop,74);
 assert.equal(JSON.stringify(api.getState()),original);
});

test('MANU 3.23.2: zamykanie podglądu bez formularza nie powoduje ponownego otwarcia oferty', () => {
 const {api,context,nodes}=boot({version:18,projects:[],tasks:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Wycena',issued:'2026-11-04',
  items:[{description:'Usługa',quantity:1,unit:'szt.',unitPrice:200}]
 }]});
 api.quotePreview('q1');
 assert.match(context.__lastModal.body,/data-quote-preview="q1"/);
 assert.equal(api.returnToQuotePreview(),false);
 assert.equal(api.getState().quotes.length,1);
});


test('MANU 3.23.2: systemowy Wstecz na Androidzie wraca z kopii do podglądu', () => {
 const {api,context,nodes}=boot({version:18,projects:[],tasks:[],quotes:[{
  id:'q1',number:'MANU-2026-001',title:'Oferta',issued:'2026-11-04',
  items:[{description:'Grawer',quantity:1,unit:'szt.',unitPrice:200}]
 }]});
 const before=JSON.stringify(api.getState());
 nodes['.modal']={scrollTop:49};
 nodes['.quote-preview-actions']={dataset:{quotePreview:'q1'}};
 api.handleAction({dataset:{action:'quote-clone',id:'q1'}});
 nodes['#quote-form']={};
 nodes['.modal']={scrollTop:0};
 delete nodes['.quote-preview-actions'];
 context.window.history={pushState:()=>{}};
 api.setBackGuardReady(true);
 api.onManuBack({state:{manuBackGuard:1}});
 assert.match(context.__lastModal.title,/Wycena MANU-2026-001/);
 assert.equal(nodes['.modal'].scrollTop,49);
 assert.equal(JSON.stringify(api.getState()),before);
});

test('MANU 3.23.2: cofanie ma animację odwrotnego obrotu kartki', () => {
 const css=fs.readFileSync(path.join(ROOT,'styles.css'),'utf8');
 assert.match(css,/\.modal\.notebook-page\.quote-back-motion/);
 assert.match(css,/@keyframes manu-quote-turn-back/);
 assert.match(appSource,/current\?\.classList\?\.add\('quote-back-motion'\)/);
});


/* MANU 15.5 — end-to-end zapis wyceny bez użycia prawdziwych danych telefonu. */
function mockQuoteForm(values,amount=250,quoteId=''){
 const fields={...values};
 const row={querySelector:selector=>{
  const map={'[name="description"]':'Grawerowanie lustra','[name="quantity"]':'2',
    '[name="unit"]':'szt.','[name="unitPrice"]':String(amount)};
  return Object.hasOwn(map,selector)?{value:map[selector]}:null;
 }};
 const saveButton={disabled:false};
 return {id:'quote-form',dataset:{quote:quoteId},values:fields,
  querySelectorAll:selector=>selector==='[data-quote-row]'?[row]:[],
  querySelector:selector=>selector==='button[type="submit"]'?saveButton:null,
  saveButton};
}
const quoteFields=()=>({
 title:'Wycena testowa',issued:'2026-11-04',validUntil:'2026-11-30',
 projectId:'',issuer:'Pracownia',issuerContact:'kontakt@example.test',
 client:'Klient A',clientContact:'client@example.test',clientAddress:'Łęczna',
 documentType:'offer',documentStyle:'minimal',introduction:'Oferta specjalna',
 deliveryTerms:'Do 14 dni',paymentTerms:'Przelew po odbiorze',
 discount:'50',notes:'Warunki'
});

test('Etap 15.5: zapis nowej oferty jest zatwierdzony przed przejściem do podglądu', async () => {
 const {api,persisted,context}=boot({version:18,projects:[],tasks:[],quotes:[]});
 api.useLocalStorage();
 const form=mockQuoteForm(quoteFields(),250);
 await api.handleSubmit(form);
 assert.equal(form.saveButton.disabled,false);
 assert.equal(api.getState().quotes.length,1);
 const quote=api.getState().quotes[0];
 assert.match(quote.number,/^MANU-\d{4}-001$/);
 assert.equal(quote.clientContact,'client@example.test');
 assert.equal(quote.documentType,'offer');
 assert.equal(quote.documentStyle,'minimal');
 assert.equal(quote.items.length,1);
 assert.equal(quote.items[0].quantity,2);
 assert.equal(quote.items[0].unitPrice,250);
 assert.equal(quote.discount,50);
 const saved=JSON.parse(persisted.get('snapshot:guest-v2'));
 assert.equal(saved.quotes.length,1);
 assert.equal(saved.quotes[0].number,quote.number);
 assert.equal(saved.quotes[0].clientAddress,'Łęczna');
 assert.match(context.__lastModal.title,/Oferta cenowa/);
 assert.match(context.__lastModal.body,/WARTOŚĆ OFERTY/);
});

test('Etap 15.5: błąd zapisu nowej wyceny nie udaje sukcesu ani nie zużywa numeru', async () => {
 const {api,persisted,rejectWrites,alerts,context}=boot({version:18,projects:[],tasks:[],quotes:[]});
 api.useLocalStorage();
 assert.equal(await api.save(),true);
 const before=persisted.get('snapshot:guest-v2');
 const form=mockQuoteForm(quoteFields(),450);
 rejectWrites(true);
 await api.handleSubmit(form);
 assert.equal(form.saveButton.disabled,false);
 assert.equal(api.getState().quotes.length,0);
 assert.deepEqual(Object.keys(api.getState().quoteCounters),[]);
 assert.equal(persisted.get('snapshot:guest-v2'),before);
 assert.match(alerts.at(-1),/Nie zapisano wyceny/);
 assert.equal(context.__lastModal,undefined);
});

test('Etap 15.5: przy błędzie aktualizacji stara oferta i jej kwoty są zachowane', async () => {
 const source={id:'q1',title:'Pierwotny dokument',number:'MANU-2026-001',
  client:'Klient',issued:'2026-11-01',discount:0,
  items:[{id:'line1',description:'Matowienie',quantity:1,unit:'szt.',unitPrice:450}]};
 const {api,persisted,rejectWrites,alerts}=boot({version:18,projects:[],tasks:[],quotes:[source]});
 api.useLocalStorage();
 assert.equal(await api.save(),true);
 const before=JSON.stringify(api.getState().quotes[0]),stored=persisted.get('snapshot:guest-v2');
 const form=mockQuoteForm(quoteFields(),999,'q1');
 rejectWrites(true);
 await api.handleSubmit(form);
 assert.equal(JSON.stringify(api.getState().quotes[0]),before);
 assert.equal(persisted.get('snapshot:guest-v2'),stored);
 assert.match(alerts.at(-1),/Nie zapisano wyceny/);
});

test('Etap 15.5: powielona oferta po zapisie ma nową numerację, oryginał bez zmian', async () => {
 const source={id:'q1',title:'Oferta pierwotna',number:'MANU-2026-001',
  issued:'2026-11-01',documentType:'offer',documentStyle:'classic',
  items:[{id:'l1',description:'Lustro',quantity:1,unit:'szt.',unitPrice:500}]};
 const {api,persisted}=boot({version:18,projects:[],tasks:[],quotes:[source]});
 api.useLocalStorage();
 const before=JSON.stringify(api.getState().quotes[0]);
 const form=mockQuoteForm({...quoteFields(),title:'Oferta — nowa'},300);
 await api.handleSubmit(form);
 assert.equal(api.getState().quotes.length,2);
 const copy=api.getState().quotes[1];
 assert.equal(copy.number,'MANU-2026-002');
 assert.equal(copy.items[0].unitPrice,300);
 assert.equal(JSON.stringify(api.getState().quotes[0]),before);
 assert.equal(JSON.parse(persisted.get('snapshot:guest-v2')).quotes.length,2);
});

test('Etap 15.5: PDF i rozliczenie projektu są niezależne od zapisanej wyceny', () => {
 const {api}=boot({version:18,tasks:[],projects:[job('zlecenie',{
  title:'Lustro 50 cm',price:500,paid:100,
  payments:[{id:'p1',kind:'zaliczka',amount:150,date:'2026-11-01'}],
  expenses:[{id:'e1',category:'materialy',amount:90,date:'2026-11-02',title:'Lustro'}],
  paymentDue:'2026-11-08'
 })],quotes:[{
  id:'q1',title:'Oferta',number:'MANU-2026-001',
  issued:'2026-11-01',documentType:'offer',client:'Klient',
  clientContact:'email@example.test',clientAddress:'Łęczna',
  introduction:'Przygotowanie lustra',deliveryTerms:'14 dni',
  paymentTerms:'Przelew',items:[{description:'Grawer',quantity:2,unit:'szt.',unitPrice:350}]
 }]});
 const before=JSON.stringify(api.getState().projects);
 const q=api.getState().quotes[0],html=api.quoteDocument(q);
 assert.match(html,/OFERTA CENOWA/);
 assert.match(html,/700/);
 assert.match(html,/email@example.test/);
 assert.match(html,/Przygotowanie lustra/);
 assert.match(html,/Przelew/);
 const finance=api.paymentControlData('2026-11-04');
 assert.equal(finance.remaining,250);
 assert.equal(finance.received,250);
 assert.equal(finance.advance,150);
 assert.equal(JSON.stringify(api.getState().projects),before);
});


test('Etap 16.1: raport kontroluje dane bez zapisywania lub modyfikacji pamięci', async () => {
 const {api,context,nodes,persisted}=boot({
  version:18,projects:[job('a',{title:'Lustro'}),job('b',{title:'Warsztat'})],tasks:[]
 });
 api.useLocalStorage();
 assert.equal(await api.save(),true);
 api.getState().projects.push(job('c',{title:'Dodatkowa praca'}));
 assert.equal(await api.save(),true);
 context.navigator.storage={persisted:async()=>true};
 const panel={innerHTML:''},button={disabled:false};
 nodes['#manu-security-audit']=panel;
 nodes['#manu-security-check']=button;
 const snapshot=persisted.get('snapshot:guest-v2'),previous=persisted.get('safety-previous-v1:guest-v2');
 const before=JSON.stringify(api.getState());
 await api.runSecurityAudit();
 assert.equal(button.disabled,false);
 assert.match(panel.innerHTML,/Bieżący zapis/);
 assert.match(panel.innerHTML,/Poprzedni zapis/);
 assert.match(panel.innerHTML,/Ochrona pamięci/);
 assert.match(panel.innerHTML,/Zgodny/);
 assert.match(panel.innerHTML,/Czytelny/);
 assert.match(panel.innerHTML,/Przyznana/);
 assert.match(panel.innerHTML,/2 projektów/);
 assert.equal(JSON.stringify(api.getState()),before);
 assert.equal(persisted.get('snapshot:guest-v2'),snapshot);
 assert.equal(persisted.get('safety-previous-v1:guest-v2'),previous);
});

test('Etap 16.1: uszkodzony zapis zostaje pokazany jako błąd bez nadpisywania', async () => {
 const {api,context,nodes,persisted}=boot({version:18,projects:[job('safe')],tasks:[]});
 api.useLocalStorage();
 assert.equal(await api.save(),true);
 persisted.set('snapshot:guest-v2','{invalid data');
 context.navigator.storage={persisted:async()=>false};
 nodes['#manu-security-audit']={innerHTML:''};
 const stateBefore=JSON.stringify(api.getState());
 await api.runSecurityAudit();
 const output=nodes['#manu-security-audit'].innerHTML;
 assert.match(output,/Wykryto problem wymagający uwagi/);
 assert.match(output,/Błąd/);
 assert.match(output,/Nieprzyznana/);
 assert.equal(persisted.get('snapshot:guest-v2'),'{invalid data');
 assert.equal(JSON.stringify(api.getState()),stateBefore);
});

test('Etap 16.1: poprawna kopia jest rozpoznawana, brak poprzedniej nie jest udawany', async () => {
 const {api,context,nodes}=boot({version:18,projects:[job('only')],tasks:[]});
 api.useLocalStorage();
 await api.save();
 const current=api.securityAuditSnapshot(api.getState());
 assert.equal(current.status,'ok');
 assert.equal(current.summary.projects,1);
 assert.equal(api.securityAuditSnapshot(null).status,'missing');
 assert.equal(api.securityAuditSnapshot('{bad').status,'invalid');
 context.navigator.storage={};
 nodes['#manu-security-audit']={innerHTML:''};
 await api.runSecurityAudit();
 const html=nodes['#manu-security-audit'].innerHTML;
 assert.match(html,/Poprzedni zapis/);
 assert.match(html,/>Brak</);
 assert.match(html,/Nieznana/);
 assert.match(html,/nie potwierdza posiadania pobranego pliku JSON/i);
});

test('Etap 16.1: raport zabezpiecza treść przed wstrzyknięciem HTML', () => {
 const {api}=boot({version:18,projects:[],tasks:[]});
 const checked=api.securityAuditSnapshot({version:18,projects:[
  job('x',{title:'<img src=x onerror=alert(1)>'})],tasks:[]});
 assert.equal(checked.status,'ok');
 assert.equal(checked.summary.projects,1);
 const markup=api.securityAuditMarkup();
 assert.doesNotMatch(markup,/<script/);
 assert.match(api.settingsPage(),/data-action="security-audit"/);
});


/* Etap 16.2 — testy bezpieczeństwa porównania lokalnej kopii i chmury. */
function bootCloudComparison(){
 const source=fs.readFileSync(path.join(ROOT,'cloud.js'),'utf8');
 const final=/\}\)\(\);\s*$/;
 assert.match(source,final);
 const injected=source.replace(final,
  'globalThis.__MANU_CLOUD_TEST={cloudDataSummary,cloudReplacePrompt};\n})();');
 const sandbox={
  window:{MANU_CLOUD_CONFIG:{}},
  document:{addEventListener:()=>{}},
  navigator:{onLine:true},
  location:{hash:'',search:''},
  localStorage:{getItem:()=>null,setItem:()=>{}},
  URLSearchParams:class{constructor(){}get(){return null;}},
  console
 };
 vm.runInNewContext(injected,sandbox,{filename:'cloud.js',timeout:3000});
 return sandbox.__MANU_CLOUD_TEST;
}
test('Etap 16.2: porównanie kopii uwzględnia klientów, projekty, wyceny i uczestników',()=>{
 const cloud=bootCloudComparison();
 const data={projects:[{title:'Warsztat',participants:[{name:'A'},{name:'B'}]}],
  clients:[{name:'D'},{name:'E'}],quotes:[{title:'Oferta'}],tasks:[{title:'Zadanie'}],
  lastSaved:'2026-11-04T16:00:00.000Z'};
 const sum=cloud.cloudDataSummary(data);
 assert.equal(sum.projects,1);
 assert.equal(sum.participants,2);
 assert.equal(sum.clients,2);
 assert.equal(sum.quotes,1);
 assert.equal(sum.tasks,1);
 assert.match(sum.lastSaved,/2026/);
});
test('Etap 16.2: ręczne pobranie chmury ostrzega o zastąpieniu lokalnej bazy',()=>{
 const cloud=bootCloudComparison();
 const local={projects:[{},{}],clients:[{}],quotes:[{},{}],tasks:[]};
 const remote={projects:[{}],clients:[],quotes:[],tasks:[{}]};
 const msg=cloud.cloudReplacePrompt('download',local,remote,7);
 assert.match(msg,/POBIERANIE Z CHMURY/);
 assert.match(msg,/Projekty: 2, klienci: 1, wyceny: 2/);
 assert.match(msg,/Projekty: 1, klienci: 0, wyceny: 0/);
 assert.match(msg,/ZASTĄPIĄ obecną bazę na telefonie/);
 assert.match(msg,/Wersja w chmurze: 7/);
 assert.match(msg,/Anuluj/);
});
test('Etap 16.2: wysłanie do chmury pokazuje oba zbiory i ostrzeżenie o zastąpieniu',()=>{
 const cloud=bootCloudComparison();
 const msg=cloud.cloudReplacePrompt('upload',{projects:[{}],quotes:[{}]},
  {projects:[{},{}],quotes:[{},{}]},12);
 assert.match(msg,/WYSYŁANIE DO CHMURY/);
 assert.match(msg,/ZASTĄPI dane w chmurze/);
 assert.match(msg,/Wersja w chmurze: 12/);
 assert.match(msg,/POZA telefonem/);
});
test('Etap 16.2: pierwsze wysłanie i pusty stan nie powodują fikcyjnych danych',()=>{
 const cloud=bootCloudComparison();
 const msg=cloud.cloudReplacePrompt('upload',{projects:[],clients:[],quotes:[],tasks:[]},null,null);
 assert.match(msg,/Brak zapisanej kopii/);
 assert.match(msg,/Wersja w chmurze: brak/);
 const sum=cloud.cloudDataSummary({projects:null,clients:'złe',quotes:[],lastSaved:'nie-data'});
 assert.equal(sum.projects,0);
 assert.equal(sum.clients,0);
 assert.equal(sum.participants,0);
 assert.equal(sum.lastSaved,'Brak potwierdzonej daty');
});
test('Etap 16.2: komunikat porównania nie wypisuje nazw i kontaktów klientów',()=>{
 const cloud=bootCloudComparison();
 const personal={projects:[{title:'Sekretne zlecenie',participants:[{name:'Jan Sekret'}]}],
  clients:[{name:'Klient Sekret',email:'sekret@example.test'}],quotes:[{client:'Pani Sekret'}],tasks:[]};
 const msg=cloud.cloudReplacePrompt('download',personal,personal,1);
 assert.doesNotMatch(msg,/Klient Sekret|sekret@example\.test|Jan Sekret|Pani Sekret|Sekretne zlecenie/);
 assert.match(msg,/projekty|Projekty/);
});


test('Etap 16.3: tryb demo odłącza prawdziwy notes i nie zapisuje testowych projektów',async()=>{
 const {api,persisted,context}=boot({version:18,projects:[job('prawdziwy',{title:'Moja własna realizacja'})],tasks:[],
  quotes:[{id:'real-q',number:'MANU-2026-001',title:'Wycena użytkownika',issued:'2026-11-04',
   items:[{description:'Lustro',quantity:1,unit:'szt.',unitPrice:200}]}]});
 api.useLocalStorage();assert.equal(await api.save(),true);
 const before=JSON.stringify(api.getState()),persistent=persisted.get('snapshot:guest-v2');
 let pauses=0,resumes=0;
 context.window.MANUCloud={pauseForDemo:()=>{pauses++},resumeAfterDemo:()=>{resumes++},isBusy:()=>false};
 await api.beginDemo();
 assert.equal(api.getDemoStatus(),true);
 assert.match(api.demoBanner(),/TRYB DEMO/);
 assert.equal(api.getState().projects.length,2);
 assert.equal(api.getState().quotes.length,1);
 assert.doesNotMatch(JSON.stringify(api.getState()),/Moja własna realizacja|Wycena użytkownika/);
 api.getState().projects.push(job('demo-new',{title:'Przykładowa trzecia realizacja'}));
 assert.equal(await api.save(),true);
 assert.equal(persisted.get('snapshot:guest-v2'),persistent);
 api.endDemo();
 assert.equal(api.getDemoStatus(),false);
 assert.equal(api.demoBanner(),'');
 assert.equal(JSON.stringify(api.getState()),before);
 assert.equal(persisted.get('snapshot:guest-v2'),persistent);
 assert.equal(pauses,1);
 assert.equal(resumes,1);
});

test('Etap 16.3: działanie chmurowe i import danych są zablokowane w demo',async()=>{
 const {api,context,persisted}=boot({version:18,projects:[job('real')],tasks:[]});
 api.useLocalStorage();await api.save();
 const before=persisted.get('snapshot:guest-v2');
 const actions=[];
 context.window.MANUCloud={pauseForDemo:()=>{},resumeAfterDemo:()=>{},isBusy:()=>false,
  action:name=>actions.push(name)};
 await api.beginDemo();
 for(const name of ['cloud-upload','cloud-download','cloud-backup','export','import','backup-apply','clear','gallery-add']){
  api.handleAction({dataset:{action:name}});
 }
 assert.equal(actions.length,0);
 assert.equal(persisted.get('snapshot:guest-v2'),before);
 assert.equal(api.getState().projects.length,2);
 const html=api.demoSettingsPage();
 assert.doesNotMatch(html,/data-action="(?:cloud-upload|cloud-download|import|backup-apply|clear)"/);
 assert.match(html,/Zakończ demo/);
 api.endDemo();
 assert.equal(api.getState().projects[0].id,'real');
});

test('Etap 16.3: szkic prawdziwego projektu nie jest czytany ani usuwany przez demo',async()=>{
 const {api,context,persisted}=boot({version:18,projects:[],tasks:[]});
 api.useLocalStorage();await api.save();
 const key='manu-new-project-draft-v1:guest-v2',raw=JSON.stringify({version:1,savedAt:Date.now(),fields:[],opened:[]});
 persisted.set(key,raw);
 assert.ok(api.readProjectDraft());
 context.window.MANUCloud={pauseForDemo:()=>{},resumeAfterDemo:()=>{},isBusy:()=>false};
 await api.beginDemo();
 assert.equal(api.readProjectDraft(),null);
 api.clearProjectDraft();
 assert.equal(persisted.get(key),raw);
 api.endDemo();
 assert.ok(api.readProjectDraft());
});

test('Etap 16.3: sesja demo nie uruchamia się podczas aktywnej operacji chmury',async()=>{
 const {api,context,persisted}=boot({version:18,projects:[job('real')],tasks:[]});
 api.useLocalStorage();await api.save();
 let paused=false;
 context.window.MANUCloud={isBusy:()=>true,pauseForDemo:()=>{paused=true}};
 await api.beginDemo();
 assert.equal(api.getDemoStatus(),false);
 assert.equal(paused,false);
 assert.equal(api.getState().projects[0].id,'real');
});

test('Etap 16.3: chmura nie może nadpisać próbnego stanu w trybie demo',async()=>{
 const {api,context,persisted}=boot({version:18,projects:[job('real')],tasks:[]});
 api.useLocalStorage();await api.save();
 const backup=persisted.get('snapshot:guest-v2');
 context.window.MANUCloud={pauseForDemo:()=>{},resumeAfterDemo:()=>{},isBusy:()=>false};
 await api.beginDemo();
 const ids=api.getState().projects.map(p=>p.id);
 assert.equal(await api.applyCloudSnapshot({version:18,projects:[job('remote')],tasks:[]}),false);
 assert.equal(api.getState().projects.map(p=>p.id).join(','),ids.join(','));
 api.endDemo();
 assert.equal(persisted.get('snapshot:guest-v2'),backup);
});

test('Etap 16.3: przykład dla twórców zawiera warsztat, zlecenie, zadanie i wycenę',()=>{
 const {api}=boot({version:18,projects:[],tasks:[]});
 const sample=api.demoSnapshot();
 assert.equal(sample.projects.length,2);
 assert.equal(sample.projects.some(p=>p.type==='Warsztat'),true);
 assert.equal(sample.projects.some(p=>p.type==='Zlecenie'),true);
 assert.equal(sample.tasks.length,1);
 assert.equal(sample.quotes.length,1);
 assert.equal(sample.clients.length,2);
 assert.equal(sample.projects.find(p=>p.type==='Warsztat').participants.length,2);
 assert.match(api.settingsPage(),/Uruchom bezpieczny tryb demo/);
});


/* MANU 3.26.1 — rzeczywista sekwencja pushState / popstate na Androidzie */
function fakeAndroidHistory(context,initial={manuBackGuard:1}){
 const listeners={};
 const entries=[{state:initial}];
 let cursor=0,exits=0;
 context.window.addEventListener=(name,fn)=>{listeners[name]=fn;};
 const history={
  state:entries[cursor].state,
  pushState(state){
   entries.splice(cursor+1);
   entries.push({state});
   cursor=entries.length-1;
   this.state=state;
  },
  replaceState(state){
   entries[cursor]={state};
   this.state=state;
  },
  back(){this.go(-1);},
  go(delta){
   const target=cursor+Number(delta);
   if(target<0){exits++;return;}
   if(target>=entries.length)return;
   cursor=target;
   this.state=entries[cursor].state;
   listeners.popstate?.({state:this.state});
  }
 };
 context.window.history=history;
 return {history,entries,get cursor(){return cursor;},get exits(){return exits;}};
}
test('MANU 3.26.1: odtworzony stary guard nie zastępuje nowego wpisu historii Androida',()=>{
 const {api,context}=boot({version:18,projects:[],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 assert.equal(android.entries.length,2);
 assert.equal(android.entries[0].state.manuBackRoot,1);
 assert.equal(android.entries[0].state.manuBackGuard,undefined);
 assert.equal(android.entries[1].state.manuBackGuard,1);
});
test('MANU 3.26.1: film — Start → Projekty → Test → Wstecz → Wstecz wraca do Startu',()=>{
 const {api,context,nodes}=boot({version:18,projects:[job('test',{title:'Test'})],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 assert.equal(api.getView(),'home');
 api.handleAction({dataset:{action:'nav',view:'projects'},closest:()=>null});
 assert.equal(api.getView(),'projects');
 assert.equal(api.getPageHistory().length,1);
 nodes['.modal']={scrollTop:0};
 android.history.back(); // Wstecz z widoku szczegółów projektu
 delete nodes['.modal']; // W prawdziwym DOM closeModal usuwa modal; harness ma stub.
 assert.equal(api.getView(),'projects');
 assert.equal(api.getPageHistory().length,1);
 android.history.back(); // Wstecz z rejestru projektów
 assert.equal(api.getView(),'home');
 assert.equal(api.getPageHistory().length,0);
 assert.equal(android.exits,0,'Nie wolno zamknąć MANU po drugim cofnięciu');
});
test('MANU 3.26.1: cofnięcie ze Startu nie wywołuje kaskadowego history.back()',()=>{
 const {api,context}=boot({version:18,projects:[],tasks:[]});
 const android=fakeAndroidHistory(context,null);
 api.initManuBackGuard();
 assert.equal(android.entries.length,2);
 android.history.back();
 assert.equal(android.exits,0,'Pojedynczy gest nie może spowodować dwóch cofnięć');
 assert.equal(api.getView(),'home');
});
test('MANU 3.26.1: niespodziewany stan null przy zamykaniu okna odbudowuje guard',()=>{
 const {api,context,nodes}=boot({version:18,projects:[],tasks:[]});
 const android=fakeAndroidHistory(context,{});
 api.initManuBackGuard();
 nodes['.modal']={scrollTop:0};
 const count=android.entries.length;
 api.onManuBack({state:null});
 assert.equal(android.entries.length,count+1);
 assert.equal(android.entries.at(-1).state.manuBackGuard,1);
});


test('MANU 3.26.2: prawdziwy projekt dostaje własny wpis historii przy otwieraniu',()=>{
 const {api,context,nodes}=boot({version:18,projects:[job('test',{title:'Test'})],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 api.useRealModalEffects();
 nodes['#modal-root']={innerHTML:''};
 nodes['#quote-print-root']={innerHTML:''};
 api.handleAction({dataset:{action:'nav',view:'projects'},closest:()=>null});
 assert.equal(android.entries.length,3);
 api.projectDetail('test');
 assert.equal(android.entries.length,4);
 assert.equal(android.entries.at(-1).state.manuProjectModal,1);
 assert.equal(api.getProjectModalGuard(),true);
 assert.match(nodes['#modal-root'].innerHTML,/MANU · KARTA REALIZACJI/);
});
test('MANU 3.26.2: dwa systemowe Wstecz — projekt → Projekty → Start, bez zamknięcia PWA',()=>{
 const {api,context,nodes}=boot({version:18,projects:[job('test',{title:'Test'})],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 api.useRealModalEffects();
 nodes['#modal-root']={innerHTML:''};
 nodes['#quote-print-root']={innerHTML:''};
 api.handleAction({dataset:{action:'nav',view:'projects'},closest:()=>null});
 api.projectDetail('test');
 nodes['.modal']={scrollTop:0,classList:{contains:()=>true}};
 const entriesBefore=android.entries.length;
 android.history.back();
 delete nodes['.modal'];
 assert.equal(api.getView(),'projects');
 assert.equal(nodes['#modal-root'].innerHTML,'');
 assert.equal(api.getProjectModalGuard(),false);
 assert.equal(android.entries.length,entriesBefore,'Systemowy Wstecz nie tworzy nowego wpisu podczas popstate');
 assert.equal(android.cursor,2);
 android.history.back();
 assert.equal(api.getView(),'home');
 assert.equal(android.exits,0);
});
test('MANU 3.26.2: X z projektu i Wstecz prowadzi do Startu bez dodatkowego zamykania',()=>{
 const {api,context,nodes}=boot({version:18,projects:[job('test',{title:'Test'})],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 api.useRealModalEffects();
 nodes['#modal-root']={innerHTML:''};
 nodes['#quote-print-root']={innerHTML:''};
 api.handleAction({dataset:{action:'nav',view:'projects'},closest:()=>null});
 api.projectDetail('test');
 nodes['.modal']={scrollTop:0,classList:{contains:()=>true}};
 api.handleAction({dataset:{action:'close'}});
 delete nodes['.modal'];
 assert.equal(nodes['#modal-root'].innerHTML,'');
 assert.equal(api.getProjectModalGuard(),false);
 assert.equal(android.history.state.manuBackGuard,1);
 assert.equal(android.history.state.manuProjectModal,undefined);
 android.history.back();
 assert.equal(api.getView(),'home');
 assert.equal(android.exits,0);
});
test('MANU 3.26.2: odświeżenie otwartej karty projektu nie dopisuje kolejnych pozycji historii',()=>{
 const {api,context,nodes}=boot({version:18,projects:[job('test',{title:'Test'})],tasks:[]});
 const android=fakeAndroidHistory(context,{manuBackGuard:1});
 api.initManuBackGuard();
 api.useRealModalEffects();
 nodes['#modal-root']={innerHTML:''};
 nodes['#quote-print-root']={innerHTML:''};
 api.handleAction({dataset:{action:'nav',view:'projects'},closest:()=>null});
 api.projectDetail('test');
 const count=android.entries.length;
 nodes['.modal']={scrollTop:0,scrollTo:()=>{},querySelector:()=>null,classList:{contains:()=>true}};
 api.projectDetail('test');
 assert.equal(android.entries.length,count,'Ponowne wyświetlenie projektu nie może tworzyć nowego wpisu');
 assert.equal(api.getProjectModalGuard(),true);
});


/* Etap 18.1 — iOS / iPadOS: testy treści i zgodności zasobów. */
test('MANU 3.29.0: iPhone pokazuje instrukcję instalacji PWA w Safari',()=>{
 const {api,context}=boot();
 context.navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
 context.navigator.platform='iPhone';
 const html=api.pwaSettingsMarkup();
 assert.match(html,/Safari na iPhonie/);
 assert.match(html,/Dodaj do ekranu początkowego/);
 assert.match(html,/oddzielną lokalną pamięć/);
 assert.doesNotMatch(html,/W Chrome na Androidzie wybierz menu/);
});
test('MANU 3.29.0: Android zachowuje Chrome, a iPadOS otrzymuje instrukcję Safari',()=>{
 const {api,context}=boot();
 context.navigator.userAgent='Mozilla/5.0 (Linux; Android 16)';
 context.navigator.platform='Linux armv8l';
 assert.match(api.pwaSettingsMarkup(),/W Chrome na Androidzie wybierz menu/);
 context.navigator.userAgent='Mozilla/5.0 (Macintosh; Intel Mac OS X)';
 context.navigator.platform='MacIntel';
 context.navigator.maxTouchPoints=5;
 assert.match(api.pwaSettingsMarkup(),/Safari na iPhonie lub iPadzie/);
});
test('MANU 3.29.0: przewodnik, zaproszenie i opinia obejmują Android i iOS',()=>{
 const {api}=boot();
 const guide=api.testerGuideMarkup();
 assert.match(guide,/Udostępnij → Dodaj do ekranu początkowego/);
 assert.match(guide,/iOS \/ iPadOS/);
 assert.match(guide,/fikcyjn/);
 const invite=api.manuTesterInvite();
 assert.match(invite,/iPhone\/iPad/);
 assert.match(invite,/zakończ demo/);
 const report=api.manuTesterReport();
 assert.match(report,/Android \/ iOS \/ iPadOS/);
 assert.match(report,/Wstecz \/ X \/ gest Safari/);
 assert.match(report,/zapis PDF/);
});
test('MANU 3.29.0: wersje ośmiu plików wymaganych do działania offline pozostają spójne',()=>{
 const index=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
 const worker=fs.readFileSync(path.join(ROOT,'service-worker.js'),'utf8');
 assert.match(appSource,/const APP_VERSION='3\.29\.4'/);
 assert.match(index,/app\.js\?v=3\.29\.4/);
 assert.match(index,/styles\.css\?v=3\.29\.4/);
 assert.match(worker,/CACHE_NAME='manu-app-v3\.29\.4'/);
 assert.match(worker,/app\.js\?v=3\.29\.4/);
 assert.match(worker,/styles\.css\?v=3\.29\.4/);
 assert.match(appSource,/cloud\.js\?v=3\.29\.4/);
 assert.match(appSource,/gallery\.js\?v=3\.29\.4/);
 assert.match(appSource,/templates\.js\?v=3\.29\.4/);
});


/* Etap 18.2 — diagnostyka nie zmienia danych ani pamięci. */
test('MANU 3.29.1: iOS bez service worker nie udaje gotowości offline',async()=>{
 const {api,context}=boot({version:18,projects:[job('x')],tasks:[]});
 context.navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
 const before=JSON.stringify(api.getState());
 const check=await api.compatProbe();
 assert.equal(check.platform,'iOS / iPadOS');
 assert.equal(check.rows.find(r=>r.name==='Pliki offline').detail,'Brak możliwości sprawdzenia');
 assert.equal(check.rows.find(r=>r.name==='Drukowanie / PDF').detail,'Brak wykrytej funkcji drukowania');
 assert.equal(JSON.stringify(api.getState()),before);
});
test('MANU 3.29.1: iPhone PWA rozpoznaje osiem plików bez modyfikacji cache',async()=>{
 const {api,context}=boot();
 context.navigator.userAgent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
 context.window.matchMedia=()=>({matches:true});
 context.window.indexedDB={};
 context.window.print=()=>{};
 context.navigator.serviceWorker={controller:{},getRegistration:async()=>({active:{}})};
 context.navigator.storage={persisted:async()=>true};
 let cacheOpens=0,cacheMatches=0;
 context.window.caches={
  keys:async()=>['manu-app-v3.29.4'],
  open:async()=>{cacheOpens++;return {match:async()=>{cacheMatches++;return {ok:true}}};}
 };
 context.location.href='https://example.org/Pracownia-app/';
 context.URL=URL;
 const check=await api.compatProbe();
 assert.equal(check.platform,'iOS / iPadOS');
 assert.equal(check.rows.find(r=>r.name==='Uruchomienie').detail,'Z ekranu głównego (PWA)');
 assert.equal(check.rows.find(r=>r.name==='Pliki offline').detail,'8/8 plików');
 assert.equal(check.rows.find(r=>r.name==='Ochrona pamięci').detail,'Przyznana');
 assert.equal(cacheOpens,1);
 assert.equal(cacheMatches,8);
});
test('MANU 3.29.1: oczekująca aktualizacja nie jest uznana za gotową',async()=>{
 const {api,context}=boot();
 context.navigator.userAgent='Mozilla/5.0 (Linux; Android 16)';
 let cacheReads=0;
 context.navigator.serviceWorker={controller:{},getRegistration:async()=>({active:{},waiting:{}})};
 context.window.caches={keys:async()=>{cacheReads++;return []}};
 const check=await api.compatProbe();
 assert.equal(check.platform,'Android');
 assert.match(check.rows.find(r=>r.name==='Pliki offline').detail,/Aktualizacja czeka/);
 assert.equal(cacheReads,0);
});
test('MANU 3.29.1: brak cache nie tworzy nowej pustej pamięci',async()=>{
 const {api,context}=boot();
 let cacheOpens=0;
 context.navigator.serviceWorker={getRegistration:async()=>({active:{}})};
 context.window.caches={keys:async()=>[],open:async()=>{cacheOpens++;return {}}};
 const result=await api.compatProbe();
 assert.match(result.rows.find(r=>r.name==='Pliki offline').detail,/Brak zestawu/);
 assert.equal(cacheOpens,0);
});
test('MANU 3.29.1: kontrola jest ukryta w rozwijanej sekcji Ustawień',()=>{
 const {api}=boot();
 const settings=api.settingsPage();
 assert.match(settings,/Kontrola zgodności urządzenia/);
 assert.match(settings,/data-action="compat-check"/);
 assert.match(api.compatPanel(),/manu-compat-result/);
 const source=api.compatMarkup();
 assert.match(source,/nie czyta projektów/);
});


/* Etap 18.5 — informacje dla testerów bez zapisu lub wysyłania danych. */
test('MANU 3.29.2: prywatność beta jest czytelna w Ustawieniach i w DEMO',()=>{
 const {api}=boot();
 assert.match(api.settingsPage(),/Dane i prywatność w wersji beta/);
 assert.match(api.demoSettingsPage(),/Dane i prywatność w wersji beta/);
 const html=api.testerPrivacyMarkup();
 assert.match(html,/IndexedDB/);
 assert.match(html,/Supabase/);
 assert.match(html,/kompletna polityka prywatności/);
 assert.match(html,/fikcyjnych danych/);
 assert.match(html,/Nie wysyła automatycznie raportu/);
 assert.match(html,/details class="smart-settings/);
 assert.doesNotMatch(html,/data-action="(?:export|import|clear|cloud-upload|cloud-download)"/);
});
test('MANU 3.29.2: zaproszenie ostrzega o zasadach beta i nie pobiera danych projektów',()=>{
 const {api}=boot({version:18,projects:[job('p',{title:'Prywatna nazwa projektu'})],tasks:[]});
 const before=JSON.stringify(api.getState());
 const invite=api.manuTesterInvite(),form=api.manuTesterReport();
 assert.match(invite,/Dane i prywatność w wersji beta/);
 assert.match(invite,/bez logowania|Nie loguj się/);
 assert.match(form,/nie dołączaj danych osobowych/);
 assert.doesNotMatch(invite+form,/Prywatna nazwa projektu/);
 assert.equal(JSON.stringify(api.getState()),before);
});
test('MANU 3.29.2: informacja o prywatności pozostaje bez pól i żądań uprawnień',()=>{
 const {api}=boot();
 const html=api.testerPrivacyMarkup();
 assert.doesNotMatch(html,/<input|<form|<script|navigator\.|localStorage\./i);
 assert.doesNotMatch(html,/data-action=/);
 const guides=api.testerGuideMarkup();
 assert.match(guides,/Plan pierwszego testu/);
});


/* MANU 3.29.3 — trzy zgłoszenia zewnętrznych testerów. */
test('MANU 3.29.3: układ kartek na telefonie pozostaje dokładnie taki jak wcześniej',()=>{
 const {api}=boot();
 const pages=['projects','clients','gallery','templates','quotes','finance','tasks','calendar'];
 assert.deepEqual(pages.map(page=>api.notebookEdge(page,false)),
  ['left','right','right','right','right','right','left','right']);
});
test('MANU 3.29.3: tablet zmienia brzeg dla każdej kolejnej kartki w bocznym menu',()=>{
 const {api,context}=boot();
 const pages=['projects','clients','gallery','templates','quotes','finance','tasks','calendar'];
 assert.deepEqual(pages.map(page=>api.notebookEdge(page,true)),
  ['left','right','left','right','left','right','left','right']);
 context.window.matchMedia=()=>({matches:true});
 assert.equal(api.notebookWideLayout(),true);
 context.window.matchMedia=()=>({matches:false});
 assert.equal(api.notebookWideLayout(),false);
});
test('MANU 3.29.3: ustawienia mają niezależne domyślnie zwinięte kafelki',()=>{
 const {api}=boot();
 const html=api.settingsPage();
 for(const key of ['account','security','offline','install','testing','intro']){
  assert.match(html,new RegExp('data-settings-section="'+key+'"'));
  assert.doesNotMatch(html,new RegExp('data-settings-section="'+key+'" open'));
 }
 assert.match(html,/Konto i synchronizacja/);
 assert.match(html,/Personalizacja MANU/);
 assert.match(html,/Inteligentne przypomnienia/);
 assert.match(html,/data-action="backup-recovery"/);
 assert.match(html,/data-action="demo-start"/);
 assert.match(html,/manu-danger-settings/);
});
test('MANU 3.29.3: kafelki zachowują stan otwarcia, bez ingerencji w dane',()=>{
 const {api}=boot({version:18,projects:[job('a')],tasks:[]});
 const before=JSON.stringify(api.getState());
 const card=api.settingsTileStart('security','Zabezpieczenia i kopie danych','shield');
 assert.match(card,/data-settings-section="security"/);
 assert.doesNotMatch(card,/open/);
 assert.equal(api.settingsTileEnd(),'</div></details>');
 assert.equal(JSON.stringify(api.getState()),before);
});
test('MANU 3.29.3: pola wyceny mobilnej dostają osobną responsywną siatkę',()=>{
 const css=fs.readFileSync(path.join(ROOT,'styles.css'),'utf8');
 assert.match(appSource,/class="form-cols quote-form-meta"/);
 assert.match(css,/#quote-form \.quote-form-meta\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:690px\)\{\s*#quote-form \.quote-form-meta\{grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/#quote-form \.quote-form-meta \.field select/);
 assert.match(css,/\.manu-settings-tile>summary/);
});

/* Etap 19 — dwa konta, jeden profil przeglądarki, bez usług produkcyjnych. */
const ownerA='aaaaaaaa-0000-4000-8000-000000000001';
const ownerB='bbbbbbbb-0000-4000-8000-000000000002';
const oldData={version:18,projects:[job('wyłącznie-A')],tasks:[],lastSaved:'2026-11-15T21:00:00.000Z'};
const oldBinding={userId:ownerA,lastSaved:oldData.lastSaved,revision:4};
test('Konto B i gość nie wczytują lokalnego zapisu konta A, także przy starej wspólnej bazie',async()=>{
 const {api,persisted}=boot();
 api.useLocalStorage();
 const raw=JSON.stringify(oldData);
 persisted.set('snapshot',raw);
 persisted.set('safety-previous-v1',raw);
 persisted.set('manu-new-project-draft-v1',JSON.stringify({version:1,fields:[],savedAt:Date.now()}));
 await api.switchWorkspace(ownerB,oldBinding);
 assert.equal(api.getState().projects.length,0);
 assert.equal(await api.readRecovery(),null);
 assert.equal(api.readProjectDraft(),null);
 await api.switchWorkspace(null,oldBinding);
 assert.equal(api.getState().projects.length,0);
 await api.switchWorkspace(ownerA,oldBinding);
 assert.equal(api.getState().projects[0].id,'wyłącznie-A');
 assert.equal(api.getState().lastSaved,oldBinding.lastSaved);
 assert.equal(persisted.get('snapshot'),raw);
 assert(!persisted.has('snapshot:guest-v2'));
 assert(!persisted.has(api.workspaceKey('snapshot',ownerB)));
});
test('Nieprzypisany lub niespójny stary zapis pozostaje nietknięty i nie jest kopiowany',async()=>{
 const {api,persisted}=boot();
 api.useLocalStorage();
 const raw=JSON.stringify({...oldData,lastSaved:'2026-11-15T22:00:00.000Z'});
 persisted.set('snapshot',raw);
 await api.switchWorkspace(ownerA,null);
 assert(api.isWorkspaceEmpty());
 await api.switchWorkspace(ownerA,oldBinding);
 assert(api.isWorkspaceEmpty());
 assert.equal(persisted.get('snapshot'),raw);
});
test('Zapis B, poprzedni zapis oraz szkic są niewidoczne w A i po wylogowaniu',async()=>{
 const {api,persisted}=boot();
 api.useLocalStorage();
 await api.switchWorkspace(ownerB,oldBinding);
 api.setState({...oldData,projects:[job('B-pierwsza')]});
 assert(await api.save());
 api.setState({...oldData,projects:[job('B-druga')]});
 assert(await api.save());
 persisted.set(api.workspaceKey('manu-new-project-draft-v1'),JSON.stringify({version:1,fields:[],savedAt:Date.now()}));
 await api.switchWorkspace(ownerA,oldBinding);
 assert.equal(api.getState().projects.length,0);
 assert.equal(api.readProjectDraft(),null);
 assert.equal(await api.readRecovery(),null);
 await api.switchWorkspace(null,oldBinding);
 assert.equal(api.getState().projects.length,0);
 await api.switchWorkspace(ownerB,oldBinding);
 assert.equal(api.getState().projects[0].id,'B-druga');
 assert.equal((await api.readRecovery()).projects[0].id,'B-pierwsza');
 assert(api.readProjectDraft());
});
test('Zapis rozpoczęty przed zmianą konta trafia tylko do pierwotnego notesu',async()=>{
 const {api,persisted,nodes}=boot();
 api.useLocalStorage();
 await api.switchWorkspace(ownerA,oldBinding);
 api.setState(oldData);
 nodes['#modal-root']={innerHTML:'Dane A'};
 nodes['#quote-print-root']={innerHTML:'Wycena A'};
 const saving=api.save(),switching=api.switchWorkspace(ownerB,oldBinding);
 assert.equal(nodes['#modal-root'].innerHTML,'');
 assert.equal(nodes['#quote-print-root'].innerHTML,'');
 await Promise.all([saving,switching]);
 assert.equal(JSON.parse(persisted.get(api.workspaceKey('snapshot',ownerA))).projects[0].id,'wyłącznie-A');
 assert(!persisted.has(api.workspaceKey('snapshot',ownerB)));
 assert(api.isWorkspaceEmpty());
});

function withCloud({offline=false,hash='',session=null,rows=new Map()}={}){
 const env=boot(), {api,context,persisted,document}=env;
 api.useLocalStorage();
 const key='manu-supabase-auth-v1', timers=[], reads=[], writes=[];
 let authCallback,delayId,release;
 context.navigator.onLine=!offline;
 context.location.hash=hash;
 context.location.pathname='/Pracownia-app/';
 context.location.origin='https://example.test';
 context.URLSearchParams=URLSearchParams;
 context.window.confirm=()=>true;
 context.window.alert=context.alert;
 context.setTimeout=(fn,ms)=>{const timer={fn,ms};timers.push(timer);return timer;};
 context.clearTimeout=timer=>{if(timer)timer.cancelled=true;};
 context.setInterval=()=>{};
 document.head={appendChild:()=>{}};
 const sessionFor=id=>id?{user:{id,email:id===ownerA?'a@example.test':'b@example.test'}}:null;
 const setAccount=(id,event=id?'SIGNED_IN':'SIGNED_OUT')=>{
  if(id)persisted.set(key,JSON.stringify(sessionFor(id)));
  else persisted.delete(key);
  authCallback(event,sessionFor(id));
 };
 if(session)persisted.set(key,JSON.stringify(sessionFor(session)));
 const cloudClient={
  auth:{
   onAuthStateChange(fn){authCallback=fn;queueMicrotask(()=>fn('INITIAL_SESSION',sessionFor(session)));},
   getSession:async()=>({data:{session:sessionFor(session)}}),
   signOut:async()=>{setAccount(null);return {};}
  },
  from(table){
   assert.equal(table,'manu_snapshots');
   let id,write;
   return {
    select(){return this;},
    eq(column,value){if(column==='user_id')id=value;return this;},
    insert(value){write=value;id=value.user_id;return this;},
    update(value){write=value;return this;},
    async maybeSingle(){
     if(write){writes.push({id,...write});rows.set(id,write);return {data:{revision:write.revision}};}
     reads.push(id);
     const data=rows.get(id)||null;
     if(id===delayId)await new Promise(resolve=>{release=resolve;});
     return {data};
    }
   };
  }
 };
 context.window.supabase={createClient:()=>cloudClient};
 context.window.MANU_CLOUD_CONFIG={url:'https://test.supabase.co',publishableKey:'sb_publishable_fixture'};
 vm.runInNewContext(fs.readFileSync(path.join(ROOT,'cloud.js'),'utf8'),context,{filename:'cloud.js'});
 const cloud=context.window.MANUCloud;
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const start=async()=>{
  await cloud.init({
   selectWorkspace:api.switchWorkspace,getState:api.getState,isWorkspaceEmpty:api.isWorkspaceEmpty,
   waitForWrites:api.waitForWrites,isStorageBlocked:()=>api.storageState().storageBlocked,
   canReplace:()=>true,applyCloud:api.applyCloudSnapshot,refresh:()=>{},notify:()=>{}
  });
  await tick();
 };
 const flush=async(ms=0)=>{
  await tick();
  const run=timers.filter(timer=>!timer.cancelled&&timer.ms===ms);
  for(const timer of run){timer.cancelled=true;timer.fn();}
  await tick();
 };
 return {...env,cloud,start,flush,setAccount,tick,reads,writes,
  delay(id){delayId=id;},release(){assert(release);delayId=null;release();}};
}

test('Potwierdzenie rejestracji B nie wczytuje ani nie wysyła zapisu A, a A zachowuje synchronizację',async()=>{
 const env=withCloud({session:ownerB,hash:'#access_token=test&type=signup',rows:new Map([[ownerA,{revision:4,payload:oldData}]])});
 const {api,persisted,cloud,reads,writes}=env;
 persisted.set('snapshot',JSON.stringify(oldData));
 persisted.set('manu_cloud_binding_v1',JSON.stringify(oldBinding));
 await env.start();await env.flush();
 assert.deepEqual(reads,[ownerB]);
 assert(api.isWorkspaceEmpty());
 assert.equal(writes.length,0);
 await cloud.action('cloud-upload'); // nawet ręczna wysyłka ma dostęp tylko do własnego notesu
 assert.equal(writes[0].id,ownerB);
 assert.equal(writes[0].payload.projects.length,0);
 await cloud.action('cloud-signout');
 assert(api.isWorkspaceEmpty());
 env.setAccount(ownerA);await env.flush();
 assert.equal(api.getState().projects[0].id,'wyłącznie-A');
 api.setState({...oldData,projects:[job('edycja-na-A')]});
 assert(await api.save());
 await env.flush(1800);
 assert.equal(writes.at(-1).id,ownerA);
 assert.equal(writes.at(-1).payload.projects[0].id,'edycja-na-A');
});

test('Odpowiedź chmury A, która przychodzi po zmianie konta, nie zastępuje notesu B',async()=>{
 const other={...oldData,projects:[job('wyłącznie-B')]};
 const {api,persisted,cloud,...env}=withCloud({session:ownerA,rows:new Map([
  [ownerA,{revision:5,payload:oldData}],[ownerB,{revision:2,payload:other}]
 ])});
 persisted.set('snapshot',JSON.stringify(oldData));
 persisted.set('manu_cloud_binding_v1',JSON.stringify(oldBinding));
 env.delay(ownerA);
 await env.start();await env.flush();
 assert(cloud.isBusy());
 env.setAccount(ownerB);
 await env.tick();
 assert(api.isWorkspaceEmpty());
 env.release();
 await env.flush();await env.flush();
 assert.equal(api.getState().projects[0].id,'wyłącznie-B');
 assert.equal(env.writes.length,0);
 assert(env.reads.includes(ownerB));
});

test('Rozpoczęta wysyłka A nie zapisuje danych pod B po zmianie sesji',async()=>{
 const {api,persisted,cloud,...env}=withCloud({session:ownerA,rows:new Map([[ownerA,{revision:4,payload:oldData}]])});
 persisted.set('snapshot',JSON.stringify(oldData));
 persisted.set('manu_cloud_binding_v1',JSON.stringify(oldBinding));
 await env.start();await env.flush();
 env.delay(ownerA);
 const pending=cloud.action('cloud-upload');
 await env.tick();
 assert(cloud.isBusy());
 env.setAccount(ownerB);
 await env.tick();env.release();
 await pending;await env.flush();
 assert.equal(env.writes.length,0);
 assert(api.isWorkspaceEmpty());
});

test('Start offline nie wyświetla poprzedniego notesu podczas otwierania linku rejestracyjnego',async()=>{
 for(const hash of ['', '#access_token=test&type=signup']){
  const {api,persisted,start}=withCloud({offline:true,hash,session:ownerA});
  persisted.set('manu-local-session-v2',JSON.stringify(ownerA));
  persisted.set(api.workspaceKey('snapshot',ownerA),JSON.stringify(oldData));
  await start();
  assert.equal(api.getState().projects.length,hash?0:1);
 }
});
