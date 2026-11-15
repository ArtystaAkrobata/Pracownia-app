(function(){
'use strict';
const KEY='manu_cloud_binding_v1';
const AUTH_KEY='manu-supabase-auth-v1';
const LOCAL_SESSION_KEY='manu-local-session-v2';
const validOwner=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const fromStorage=key=>{try{return JSON.parse(localStorage.getItem(key)||'null')}catch(e){return null}};
const bindingKey=id=>KEY+':account:'+id;
function hasAuthRedirect(){
 try{
  const hash=new URLSearchParams(location.hash.slice(1)),query=new URLSearchParams(location.search);
  return ['access_token','refresh_token','code','token_hash','error','error_code','type'].some(key=>hash.has(key)||query.has(key));
 }catch(e){return true;}
}
const redirectPending=hasAuthRedirect();
const config=window.MANU_CLOUD_CONFIG||{};
const URL_PATTERN=/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i;
const validConfig=URL_PATTERN.test(String(config.url||'')) &&
  /^(sb_publishable_|eyJ)/.test(String(config.publishableKey||''));
let bridge=null,client=null,user=null,binding=null,remote=null;
let busy=false,ready=false,conflict=false,applying=false,errorText='',notice='';
let recoveryMode=false;
const recoveryFromUrl=(()=>{
 try{
  const hash=new URLSearchParams(location.hash.slice(1));
  const query=new URLSearchParams(location.search);
  return hash.get('type')==='recovery'||query.get('type')==='recovery';
 }catch(e){return false;}
})();
let timer=null,activeUserId=undefined,demoPaused=false;
let accountGeneration=0,workspaceReady=false,workspacePromise=Promise.resolve(),hasObservedSession=false;
const currentAccount=stamp=>workspaceReady&&stamp.generation===accountGeneration&&stamp.id===user?.id;
const accountStamp=()=>({id:user?.id,generation:accountGeneration});
const cloudAvailable=()=>workspaceReady&&!!client&&!!user&&!recoveryMode&&!demoStopped();
function offlineSession(){
 if(redirectPending)return null;
 const saved=fromStorage(AUTH_KEY)?.user;
 return validOwner(saved?.id)&&saved.id===fromStorage(LOCAL_SESSION_KEY)?saved:null;
}
function showAccount(event,next){
 const verified=validOwner(next?.id)?next:null,id=verified?.id||null;
 const changed=activeUserId!==id;
 user=verified;
 if(changed||event==='SIGNED_OUT')recoveryMode=false;
 if(event==='PASSWORD_RECOVERY'||(verified&&recoveryFromUrl&&activeUserId===undefined))recoveryMode=true;
 if(changed){
  activeUserId=id;
  const generation=++accountGeneration,legacy=fromStorage(KEY);
  clearTimeout(timer);timer=null;ready=false;conflict=false;remote=null;binding=null;
  errorText='';notice='';demoPaused=false;workspaceReady=false;
  workspacePromise=(async()=>{
   try{
    const selected=await bridge.selectWorkspace(id,legacy);
    if(generation!==accountGeneration||!selected)return;
    workspaceReady=true;
    if(recoveryMode){notice='Ustaw nowe hasło do konta MANU.';bridge?.openSettings?.();}
    renderIfSettings(true);
    bridge?.refreshHome?.();
    queueInspection();
   }catch(e){if(generation===accountGeneration){errorText=textError(e);renderIfSettings(true);}}
  })();
 }else if(workspaceReady){
  if(event==='PASSWORD_RECOVERY'){notice='Ustaw nowe hasło do konta MANU.';clearTimeout(timer);bridge?.openSettings?.();}
  renderIfSettings(event==='SIGNED_OUT'||event==='PASSWORD_RECOVERY');
  bridge?.refreshHome?.();
 }
 return workspacePromise;
}
function acceptSession(event,next){
 hasObservedSession=true;
 if(event==='SIGNED_OUT'||validOwner(next?.id)){
  try{localStorage.setItem(LOCAL_SESSION_KEY,JSON.stringify(next?.id||null));}catch(e){}
 }
 return showAccount(event,next);
}
function queueInspection(){
 // Nie wykonuj operacji Supabase bezpośrednio z blokady onAuthStateChange.
 setTimeout(()=>{if(cloudAvailable())void inspect();},0);
}
function finishOperation(stamp){
 busy=false;
 if(stamp.generation!==accountGeneration)queueInspection();
 renderIfSettings();
}
const demoStopped=()=>demoPaused||!!bridge?.isDemo?.();

const escape=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[ch]));
function readBinding(id){
 const key=bindingKey(id),raw=localStorage.getItem(key);
 if(raw!==null)return fromStorage(key);
 const legacy=fromStorage(KEY);
 return legacy?.userId===id?legacy:null;
}
function storeBinding(id,revision,lastSaved){
 binding={userId:id,revision,lastSaved};
 try{localStorage.setItem(bindingKey(id),JSON.stringify(binding))}catch(e){
  notice='Nie można zapisać informacji o synchronizacji na telefonie.';
 }
}
// Import kopii JSON na urządzenie nie zezwala na automatyczne nadpisanie chmury.
function localRestored(){
 clearTimeout(timer);timer=null;
 ready=false;conflict=true;remote=null;binding=null;
 try{if(user)localStorage.setItem(bindingKey(user.id),'null')}catch(e){
  console.warn('MANU: nie można wyczyścić powiązania chmury po przywróceniu',e);
 }
 notice='Przywrócono kopię w tym notesie. Synchronizacja automatyczna została wstrzymana. Zachowaj obie kopie i ręcznie wybierz „Wyślij” lub „Pobierz”.';
 renderIfSettings();
}
// Nie niszcz rozpoczętego formularza hasła podczas odświeżania sesji lub kontroli chmury.
function isAccountFormEditing(){
 const changingPassword=!!document.querySelector('.cloud-password-details[open]');
 const recoveringPassword=!!document.querySelector('#cloud-reset-password-form');
 const activeForm=document.activeElement?.closest?.('#cloud-auth-form, #cloud-profile-form');
 return changingPassword||recoveringPassword||!!activeForm;
}
function renderIfSettings(force=false){
 if(!force&&isAccountFormEditing())return;
 if(bridge)bridge.refresh();
}
function emit(message){notice=message;if(bridge)bridge.notify(message);renderIfSettings()}
function textError(err){
 const text=String(err?.message||err||'Nieznany błąd');
 if(/Failed to fetch|NetworkError|fetch failed/i.test(text))return 'Brak połączenia z chmurą. Dane nadal są lokalne.';
 if(/Invalid login credentials/i.test(text))return 'Nieprawidłowy e-mail lub hasło (albo konto nie zostało potwierdzone).';
 return text.length>180?text.slice(0,180)+'…':text;
}
function statusMarkup(){
 if(!validConfig)return '<div class="surface settings-group cloud-section"><h3>☁ Konto i chmura — etap 7</h3>'+
 '<p>Moduł jest przygotowany, ale <b>chmura nie została jeszcze połączona</b>. Wszystkie projekty, wyceny i terminy nadal zapisują się tylko na tym urządzeniu.</p>'+
 '<p class="muted small">Do uruchomienia logowania potrzebny jest projekt Supabase i publiczna konfiguracja. Najpierw pobierz kopię JSON w sekcji poniżej.</p></div>';
 let body='';
 if(!client){
  body='<p>'+escape(errorText||(navigator.onLine===false?'Brak internetu. Otworzono lokalny notes.':'Inicjowanie bezpiecznego połączenia…'))+'</p>';
 }else if(!workspaceReady){
  body='<p>Otwieramy notes przypisany do konta…</p>';
 }else if(!user){
  body='<p>Każde konto ma osobny notes. Dane zapisane bez logowania nie pojawią się automatycznie na koncie.</p>' +
  '<form id="cloud-auth-form" class="cloud-auth-form">'+
  '<label>E-mail<input name="email" type="email" autocomplete="email" required maxlength="254"></label>'+
  '<label>Hasło<input name="password" type="password" autocomplete="current-password" required minlength="8"></label>'+
  '<div class="settings-actions"><button type="submit" class="btn" name="mode" value="login">Zaloguj się</button>'+
  '<button type="submit" class="btn secondary" name="mode" value="register">Utwórz konto</button></div></form>'+
  '<div class="cloud-auth-help"><button type="button" class="btn ghost" data-action="cloud-forgot">Nie pamiętasz hasła?</button></div>'+
  '<p class="muted tiny">Po rejestracji może być wymagane kliknięcie linku w e-mailu. Reset hasła jest wysyłany wyłącznie na podany adres.</p>';
 }else if(recoveryMode){
  body='<p>Otrzymaliśmy potwierdzenie linku do odzyskiwania konta. Ustaw nowe hasło dla <b>'+escape(user.email||'Twojego konta')+'</b>.</p>'+
  '<form id="cloud-reset-password-form" class="cloud-auth-form">'+
  '<label>Nowe hasło (minimum 12 znaków)<input name="password" type="password" autocomplete="new-password" minlength="12" required></label>'+
  '<label>Powtórz nowe hasło<input name="confirm" type="password" autocomplete="new-password" minlength="12" required></label>'+
  '<button type="submit" class="btn">Zapisz nowe hasło</button></form>'+
  '<p class="muted tiny">Po zapisaniu hasła wrócisz do profilu. Nie wysyłaj swojego hasła ani linku resetującego nikomu.</p>';
 }else{
  const connected=ready && !conflict && binding?.userId===user.id;
  const offline=navigator.onLine===false;
  // Po pracy bez sieci nie nazywaj lokalnych zmian "zsynchronizowanymi".
  const pendingLocal=!!(binding?.userId===user.id && bridge?.getState?.().lastSaved!==binding.lastSaved);
  const current=remote?('W chmurze: wersja '+remote.revision):'Brak zapisanej kopii w chmurze';
  body='<p><b>Konto:</b> '+escape(user.email||'Zalogowano')+'</p>'+
  '<p class="cloud-status '+(conflict||offline||pendingLocal?'cloud-status-warning':'')+'">'+
  (conflict?'⚠ Wersje danych różnią się. Synchronizacja zatrzymana.':
   offline?(pendingLocal?'⏳ Brak internetu. Nowe zmiany są zapisane lokalnie i czekają na sprawdzenie synchronizacji.':'Offline: dane pozostają lokalne. Po odzyskaniu sieci MANU sprawdzi chmurę.'):
   connected?(pendingLocal?'⏳ Zmiany zapisane lokalnie. MANU sprawdzi wersję w chmurze przed wysłaniem.':'✓ Lokalna kopia jest zsynchronizowana z chmurą.'):
   'Synchronizacja nieaktywna. Najpierw wybierz, którą kopię zachować.')+'</p>'+
  '<p class="muted small">'+escape(current)+'</p>'+
  '<div class="settings-actions">'+
  '<button type="button" class="btn" data-action="cloud-upload">Wyślij dane lokalne do chmury</button>'+
  '<button type="button" class="btn secondary" data-action="cloud-download">Pobierz dane z chmury</button>'+
  '<button type="button" class="btn secondary" data-action="cloud-check">Sprawdź synchronizację</button>'+
  '<button type="button" class="btn ghost" data-action="cloud-backup">Pobierz kopię chmury</button>'+
  '<button type="button" class="btn ghost" data-action="cloud-signout">Wyloguj się</button></div>'+
  '<p class="muted tiny">„Wyślij” i „Pobierz” mogą zastąpić istniejące dane. Zapisz wcześniej kopie JSON obu wersji. Wylogowanie zamyka notes konta bez usuwania zapisanych danych.</p>'+
  '<section class="cloud-profile" aria-label="Profil i zabezpieczenia konta">'+
  '<h4>Profil użytkownika</h4>'+
  '<p class="muted small">E-mail: <b>'+escape(user.email||'')+'</b></p>'+
  '<form id="cloud-profile-form" class="cloud-auth-form">'+
  '<label>Nazwa wyświetlana<input name="displayName" type="text" autocomplete="nickname" maxlength="48" value="'+escape(user.user_metadata?.display_name||'')+'" placeholder="Jak mamy Cię nazywać?"></label>'+
  '<button type="submit" class="btn secondary">Zapisz nazwę profilu</button></form>'+
  '<details class="cloud-password-details"><summary>Zmień hasło</summary>'+
  '<form id="cloud-change-password-form" class="cloud-auth-form">'+
  '<label>Obecne hasło<input name="current" type="password" autocomplete="current-password" required></label>'+
  '<label>Nowe hasło (minimum 12 znaków)<input name="password" type="password" minlength="12" autocomplete="new-password" required></label>'+
  '<label>Powtórz nowe hasło<input name="confirm" type="password" minlength="12" autocomplete="new-password" required></label>'+
  '<button type="submit" class="btn">Zapisz nowe hasło</button></form>'+
  '<p class="muted tiny">Jeśli nie pamiętasz obecnego hasła, zamiast tego użyj linku e-mail poniżej.</p></details>'+
  '<button type="button" class="btn ghost cloud-reset-link" data-action="cloud-send-reset">Wyślij link do odzyskania hasła</button>'+
  '</section>';
 }
 return '<div class="surface settings-group cloud-section"><h3>☁ Konto i synchronizacja</h3>'+
  body+(notice?'<p class="muted small" role="status">'+escape(notice)+'</p>':'')+
  (errorText&&client?'<p class="cloud-status cloud-status-warning">'+escape(errorText)+'</p>':'')+'</div>';
}

/* Etap 16.2 — porównanie kopii przed każdą ręczną operacją zastąpienia danych.
   Liczymy tylko rekordy i daty; nie ujawniamy danych klientów w oknie potwierdzenia. */
function cloudDataSummary(snapshot){
 const x=snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)?snapshot:{};
 const count=key=>Array.isArray(x[key])?x[key].length:0;
 return {
  projects:count('projects'),clients:count('clients'),quotes:count('quotes'),
  tasks:count('tasks'),participants:Array.isArray(x.projects)
    ?x.projects.reduce((n,p)=>n+(Array.isArray(p?.participants)?p.participants.length:0),0):0,
  lastSaved:typeof x.lastSaved==='string'&&Number.isFinite(Date.parse(x.lastSaved))
    ?new Date(x.lastSaved).toLocaleString('pl-PL',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
    :'Brak potwierdzonej daty'
 };
}
function cloudReplacePrompt(direction,localSnapshot,remoteSnapshot,revision){
 const local=cloudDataSummary(localSnapshot),remote=cloudDataSummary(remoteSnapshot);
 const rows=x=>'Projekty: '+x.projects+', klienci: '+x.clients+', wyceny: '+x.quotes
  +', zadania: '+x.tasks+', uczestnicy: '+x.participants
  +'\nOstatni zapis: '+x.lastSaved;
 const isUpload=direction==='upload';
 return (isUpload?'WYSYŁANIE DO CHMURY':'POBIERANIE Z CHMURY')
  +'\n\nDane na telefonie:\n'+rows(local)
  +'\n\nDane w chmurze:\n'+(remoteSnapshot?rows(remote):'Brak zapisanej kopii')
  +'\nWersja w chmurze: '+(Number.isSafeInteger(revision)?revision:'brak')
  +'\n\n'+(isUpload
   ?'Nowa wersja z telefonu ZASTĄPI dane w chmurze.'
   :'Dane z chmury ZASTĄPIĄ obecną bazę na telefonie.')
  +'\n\nPrzed kontynuacją zachowaj sprawdzoną kopię JSON POZA telefonem.'
  +'\nJeśli wersje różnią się lub nie masz pewności, wybierz Anuluj i najpierw pobierz kopie obu wersji.'
  +'\n\nKontynuować?';
}

async function fetchRemote(stamp){
 if(!currentAccount(stamp))throw Error('Zaloguj się ponownie.');
 const {data,error}=await client.from('manu_snapshots').select('payload,revision,updated_at').eq('user_id',stamp.id).maybeSingle();
 if(!currentAccount(stamp))return null;
 if(error)throw error;
 remote=data;
 return data;
}
async function applyRecord(row,stamp){
 if(!currentAccount(stamp))return false;
 if(demoStopped())throw Error('W trybie DEMO synchronizacja jest wyłączona.');
 if(bridge?.isBackupApplying?.())throw Error('Trwa przywracanie lokalnej kopii. Nie pobrano danych z chmury.');
 if(!row||!bridge)throw Error('Brak kopii danych w chmurze.');
 if(!bridge.canReplace())throw Error('Najpierw zamknij otwarty formularz, aby nie stracić niezapisanych zmian.');
 applying=true;
 try{
  const expectedLastSaved=bridge.getState().lastSaved;
  await bridge.waitForWrites();
  if(!currentAccount(stamp))return false;
  if(bridge.getState().lastSaved!==expectedLastSaved)throw Error('W trakcie pobierania chmury zmieniły się dane na telefonie. Sprawdź synchronizację ponownie.');
  const saved=await bridge.applyCloud(row.payload,expectedLastSaved);
  if(!currentAccount(stamp))return false;
  if(!saved)throw Error('Lokalne dane zmieniły się w trakcie synchronizacji albo zapis nie powiódł się. Nie zastąpiono danych.');
  storeBinding(stamp.id,row.revision,bridge.getState().lastSaved);
  ready=true;conflict=false;errorText='';
  return true;
 }finally{applying=false;}
}
async function inspect(){
 if(!cloudAvailable()||busy)return;
 const stamp=accountStamp();
 if(navigator.onLine===false){
  notice='Brak internetu. Dane pozostają lokalne. Sprawdzenie chmury nastąpi po powrocie połączenia.';
  renderIfSettings();
  return;
 }
 busy=true;
 try{
  binding=readBinding(stamp.id);
  const row=await fetchRemote(stamp);
  if(!currentAccount(stamp)||demoStopped())return;
  // Po odpowiedzi serwera odczekaj na lokalne zapisy, zanim zdecydujesz o pobraniu nowszej wersji.
  await bridge.waitForWrites();
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  if(bridge.isStorageBlocked())throw Error('Lokalny zapis jest wstrzymany. Nie zmieniono danych z chmury.');
  ready=false;conflict=false;
  if(row&&bridge.isWorkspaceEmpty?.()&&bridge.canReplace()){
   if(await applyRecord(row,stamp))emit('Otworzono dane tego konta z chmury.');
  }else if(binding?.userId===stamp.id){
   if(row&&row.revision===binding.revision){
    ready=true;
    if(bridge.getState().lastSaved!==binding.lastSaved)schedulePush();
   }else if(row && bridge.getState().lastSaved===binding.lastSaved && bridge.canReplace()){
    if(await applyRecord(row,stamp))emit('Pobrano nowsze dane z chmury.');
   }else{
    conflict=true;
    notice='Dane lokalne i w chmurze wymagają decyzji. Pobierz kopie JSON przed zmianą.';
   }
  }else{
   notice=row?'Ten notes ma lokalny zapis. Wybierz ręcznie wersję do zachowania.':'Chmura tego konta jest pusta. Możesz przesłać dane z jego notesu.';
  }
  if(currentAccount(stamp))errorText='';
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);ready=false;}}
 finally{finishOperation(stamp);}
}
function schedulePush(){
 if(!cloudAvailable()||!ready||conflict||applying)return;
 clearTimeout(timer);
 const stamp=accountStamp();
 timer=setTimeout(()=>{timer=null;if(currentAccount(stamp))void push(false)},1800);
}
async function push(manual){
 if(!cloudAvailable()||busy)return;
 const stamp=accountStamp();
 if(!manual && (!ready||conflict||binding?.userId!==user.id))return;
 if(navigator.onLine===false){notice='Brak sieci. Dane pozostają lokalnie do ponowienia synchronizacji.';renderIfSettings();return;}
 busy=true;
 try{
  await bridge.waitForWrites();
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  if(bridge.isStorageBlocked())throw Error('Lokalny zapis jest wstrzymany. Nie wysłano danych do chmury.');
  const row=await fetchRemote(stamp);
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  binding=readBinding(stamp.id);
  if(!manual && ((row?.revision||0)!==(binding?.revision||0)||binding?.userId!==user.id)){
   conflict=true;ready=false;
   throw Error('Chmura została zmieniona na innym urządzeniu. Najpierw wybierz, którą wersję zachować.');
  }
  if(manual && !window.confirm(cloudReplacePrompt('upload',bridge.getState(),row?.payload||null,row?.revision)))return;
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  const snapshot=structuredClone(bridge.getState()),savedAt=snapshot.lastSaved;
  let response;
  if(row){
   response=await client.from('manu_snapshots')
    .update({payload:snapshot,revision:row.revision+1,updated_at:new Date().toISOString()})
    .eq('user_id',stamp.id).eq('revision',row.revision).select('revision').maybeSingle();
  }else{
   response=await client.from('manu_snapshots')
    .insert({user_id:stamp.id,payload:snapshot,revision:1}).select('revision').maybeSingle();
  }
  if(!currentAccount(stamp))return;
  if(response.error)throw response.error;
  if(!response.data)throw Error('Wykryto równoczesną zmianę. Nie nadpisano drugiej wersji danych.');
  remote={revision:response.data.revision};
  storeBinding(stamp.id,response.data.revision,savedAt);
  ready=true;conflict=false;errorText='';
  if(manual)emit('Dane zapisano w chmurze. Włączono automatyczną synchronizację.');
  if(bridge.getState().lastSaved!==savedAt)schedulePush();
 }catch(e){
  if(!currentAccount(stamp))return;
  // Utrata sieci nie oznacza rozbieżności wersji. Lokalny zapis zostaje bez zmian.
  const networkError=navigator.onLine===false||/Failed to fetch|NetworkError|fetch failed|Load failed|Network request failed/i.test(String(e?.message||e));
  ready=false;
  if(networkError){
   conflict=false;
   errorText='';
   notice='Połączenie z chmurą przerwane. Zmiany są zachowane lokalnie; po powrocie internetu MANU sprawdzi wersje przed wysłaniem.';
  }else{
   conflict=true;
   errorText=textError(e);
  }
  if(manual)window.alert('Nie udało się zapisać w chmurze: '+(errorText||notice));
 }finally{finishOperation(stamp);}
}
async function download(){
 if(!cloudAvailable()||busy)return;
 const stamp=accountStamp();
 busy=true;
 try{
  await bridge.waitForWrites();
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  if(bridge.isStorageBlocked())throw Error('Zapis lokalny jest wstrzymany. Nie pobrano chmury i nie zmieniono bazy.');
  const row=await fetchRemote(stamp);
  if(!currentAccount(stamp)||demoStopped()||bridge?.isBackupApplying?.())return;
  if(!row){emit('Na koncie nie ma jeszcze danych do pobrania.');return;}
  const local=bridge.getState();
  if(!bridge.canReplace())throw Error('Zamknij otwarte formularze przed pobieraniem chmury.');
  if(!window.confirm(cloudReplacePrompt('download',local,row.payload,row.revision)))return;
  if(await applyRecord(row,stamp))emit('Pobrano dane z chmury. Automatyczna synchronizacja włączona.');
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);window.alert('Nie udało się pobrać: '+errorText)}}
 finally{finishOperation(stamp);}
}
async function cloudBackup(){
 if(!cloudAvailable()||busy)return;
 const stamp=accountStamp();
 busy=true;
 try{
  const row=await fetchRemote(stamp);
  if(!currentAccount(stamp))return;
  if(!row){emit('Nie ma jeszcze kopii w chmurze.');return;}
  const json=JSON.stringify(row.payload,null,2);
  const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='manu-chmura-wersja-'+row.revision+'.json';
  document.body.appendChild(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  emit('Przygotowano kopię z chmury. Sprawdź folder Pobrane.');
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);window.alert(errorText)}}
 finally{finishOperation(stamp);}
}
async function signOut(){
 if(!client||busy||!workspaceReady)return;
 if(!window.confirm('Wylogować się z MANU? Notes tego konta zostanie zamknięty bez usuwania danych.'))return;
 clearTimeout(timer);ready=false;busy=true;
 try{
  const {error}=await client.auth.signOut({scope:'local'});if(error)throw error;
  if(user)await acceptSession('SIGNED_OUT',null);
  else await workspacePromise;
  if(!user){notice='Wylogowano. Dane pozostają zapisane w notesie konta.';bridge?.openSettings?.();}
 }catch(e){errorText=textError(e);window.alert(errorText)}
 finally{busy=false;renderIfSettings(true);if(cloudAvailable())queueInspection();}
}
async function authSubmit(event){
 event.preventDefault();
 if(!client||busy||!workspaceReady||user)return;
 const form=event.target;
 const email=String(form.elements.email.value||'').trim(),password=String(form.elements.password.value||'');
 const mode=event.submitter?.value||'login';
 if(!email||password.length<8){window.alert('Podaj e-mail i hasło mające co najmniej 8 znaków.');return;}
 busy=true;
 try{
  const result=mode==='register'?
   await client.auth.signUp({email,password,options:{emailRedirectTo:location.origin+location.pathname}}):
   await client.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  form.elements.password.value='';
  if(mode==='register'&&!result.data?.session)emit('Sprawdź pocztę i potwierdź adres e-mail. Następnie zaloguj się.');
  else if(!workspaceReady)await workspacePromise;
 }catch(e){errorText=textError(e);window.alert(errorText)}
 finally{busy=false;renderIfSettings(true);if(cloudAvailable())queueInspection();}
}

function checkNewPassword(form){
 const password=String(form.elements.password.value||'');
 const confirmPassword=String(form.elements.confirm.value||'');
 if(password.length<12){window.alert('Nowe hasło musi mieć co najmniej 12 znaków.');return null;}
 if(password!==confirmPassword){window.alert('Hasła się różnią.');return null;}
 return password;
}
async function requestPasswordReset(email){
 if(!client||busy||!workspaceReady)return;
 const normalized=String(email||'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)){
  window.alert('Wpisz poprawny adres e-mail w formularzu logowania.');return;
 }
 busy=true;
 try{
  const redirectTo=location.origin+location.pathname;
  const {error}=await client.auth.resetPasswordForEmail(normalized,{redirectTo});
  if(error)throw error;
  errorText='';
  emit('Jeśli konto istnieje, wyślemy na podany e-mail link do zmiany hasła. Sprawdź również spam.');
 }catch(e){errorText=textError(e);window.alert('Nie udało się wysłać wiadomości: '+errorText);}
 finally{busy=false;renderIfSettings();}
}
async function saveProfile(event){
 event.preventDefault();
 if(!client||!user||!workspaceReady||busy)return;
 const form=event.target;
 const name=String(form.elements.displayName.value||'').trim().replace(/\s+/g,' ').slice(0,48);
 if(!name){window.alert('Podaj nazwę profilu.');return;}
 const stamp=accountStamp();
 busy=true;
 try{
  const {data,error}=await client.auth.updateUser({data:{display_name:name}});
  if(!currentAccount(stamp))return;
  if(error)throw error;
  user=data.user||user;errorText='';
  emit('Zapisano nazwę profilu.');
  bridge?.refreshHome?.();
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);window.alert('Nie udało się zapisać profilu: '+errorText);}}
 finally{finishOperation(stamp);renderIfSettings(true);}
}
async function changePassword(event){
 event.preventDefault();
 if(!client||!user||!workspaceReady||busy)return;
 const form=event.target;
 const newPassword=checkNewPassword(form);
 if(!newPassword)return;
 const currentPassword=String(form.elements.current.value||'');
 if(!currentPassword){window.alert('Podaj obecne hasło.');return;}
 if(currentPassword===newPassword){window.alert('Nowe hasło musi różnić się od dotychczasowego.');return;}
 const stamp=accountStamp();
 busy=true;
 try{
  const {error}=await client.auth.updateUser({password:newPassword,current_password:currentPassword});
  if(!currentAccount(stamp))return;
  if(error)throw error;
  form.reset();errorText='';
  emit('Hasło zostało zmienione. Używaj nowego hasła przy kolejnym logowaniu.');
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);window.alert('Nie udało się zmienić hasła: '+errorText);}}
 finally{finishOperation(stamp);renderIfSettings(true);}
}
async function finishRecovery(event){
 event.preventDefault();
 if(!client||!user||!workspaceReady||!recoveryMode||busy)return;
 const form=event.target;
 const newPassword=checkNewPassword(form);
 if(!newPassword)return;
 let completed=false;
 const stamp=accountStamp();
 busy=true;
 try{
  const {error}=await client.auth.updateUser({password:newPassword});
  if(!currentAccount(stamp))return;
  if(error)throw error;
  form.reset();recoveryMode=false;errorText='';completed=true;
  emit('Nowe hasło zapisano. Konto jest ponownie dostępne.');
 }catch(e){if(currentAccount(stamp)){errorText=textError(e);window.alert('Nie udało się zapisać hasła: '+errorText);}}
 finally{finishOperation(stamp);if(completed)queueInspection();}
}
function loadLibrary(){
 return new Promise((resolve,reject)=>{
  if(window.supabase?.createClient){resolve();return;}
  const script=document.createElement('script');
  const bail=setTimeout(()=>{script.remove();reject(Error('Nie udało się połączyć z usługą kont.'));},4500);
  script.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  script.onload=()=>{clearTimeout(bail);window.supabase?.createClient?resolve():reject(Error('Nie załadowano biblioteki chmury.'));};
  script.onerror=()=>{clearTimeout(bail);reject(Error('Nie można pobrać biblioteki chmury. Sprawdź internet.'));};
  document.head.appendChild(script);
 });
}
let connecting=false;
async function connect(){
 if(!validConfig||client||connecting)return;
 connecting=true;
 try{
  await loadLibrary();
  client=window.supabase.createClient(config.url.replace(/\/$/,''),config.publishableKey,{
   auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:AUTH_KEY}
  });
  client.auth.onAuthStateChange((event,session)=>{
   // Return synchronously. No awaited call to Supabase from its auth callback.
   void acceptSession(event,session?.user||null);
  });
  const result=await client.auth.getSession();
  if(!hasObservedSession)await acceptSession('INITIAL_SESSION',result.data?.session?.user||null);
  if(result.error&&workspaceReady){errorText=textError(result.error);renderIfSettings();}
 }catch(e){
  if(!hasObservedSession){client=null;if(!workspaceReady)await showAccount('LOCAL_FALLBACK',offlineSession());}
  errorText=textError(e);renderIfSettings();
 }finally{connecting=false;}
}
async function init(callbacks){
 bridge=callbacks;
 if(!validConfig){await showAccount('LOCAL_FALLBACK',null);return;}
 // An offline start may reopen only the last signed-in account, never the legacy shared slot.
 if(navigator.onLine===false){
  await showAccount('LOCAL_FALLBACK',offlineSession());
 }else void connect();
 window.addEventListener('online',()=>{if(!client)void connect();else queueInspection()});
 // If auth storage changes while the library is unavailable, close the previous offline workspace.
 window.addEventListener('storage',event=>{
  if(!client&&(event.key===AUTH_KEY||event.key===LOCAL_SESSION_KEY||event.key===null)){
   void showAccount('LOCAL_FALLBACK',offlineSession());
  }
 });
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&user)queueInspection()});
 setInterval(()=>{if(user&&document.visibilityState==='visible')queueInspection()},90000);
}
document.addEventListener('toggle',event=>{
 const el=event.target;
 if(el?.matches?.('.cloud-password-details')&&!el.open&&el.isConnected){
  renderIfSettings();
 }
},true);
document.addEventListener('submit',event=>{
 const id=event.target?.id;
 if(id==='cloud-auth-form')void authSubmit(event);
 else if(id==='cloud-profile-form')void saveProfile(event);
 else if(id==='cloud-change-password-form')void changePassword(event);
 else if(id==='cloud-reset-password-form')void finishRecovery(event);
});

const GALLERY_BUCKET='manu-gallery';
function galleryConnected(){
 return cloudAvailable()&&ready&&!conflict&&binding?.userId===user.id;
}
function galleryEnsureReady(){
 if(!client||!user)throw Error('Zaloguj się do MANU, aby używać prywatnej galerii.');
 if(!galleryConnected())throw Error('Włącz i sprawdź synchronizację w Ustawieniach przed wysyłaniem zdjęć.');
 if(navigator.onLine===false)throw Error('Zdjęcia wymagają połączenia z internetem.');
}
function galleryValidatePath(path){
 if(!client||!user||typeof path!=='string')throw Error('Brak dostępu do zdjęcia.');
 const prefix=user.id+'/';
 if(!path.startsWith(prefix)||!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.jpg$/.test(path)){
  throw Error('Nieprawidłowa ścieżka zdjęcia.');
 }
 return path;
}
async function galleryUpload(projectId,blob){
 galleryEnsureReady();
 const stamp=accountStamp();
 const name=String(projectId||'');
 if(!/^[a-zA-Z0-9_-]{1,120}$/.test(name))throw Error('Nieprawidłowy projekt.');
 if(!(blob instanceof Blob)||blob.type!=='image/jpeg'||blob.size<=0||blob.size>5242880){
  throw Error('Zdjęcie musi być zapisane jako JPEG i mieć maksymalnie 5 MB.');
 }
 const id=crypto.randomUUID();
 const path=stamp.id+'/'+name+'/'+id+'.jpg';
 const {error}=await client.storage.from(GALLERY_BUCKET).upload(path,blob,{
  contentType:'image/jpeg',cacheControl:'3600',upsert:false
 });
 if(!currentAccount(stamp))throw Error('Konto MANU zostało zmienione.');
 if(error){
  if(/bucket not found|not found|does not exist/i.test(String(error.message||'')))
   throw Error('Nie uruchomiono jeszcze magazynu zdjęć. Wykonaj kod supabase/manu_gallery.sql w SQL Editor.');
  throw error;
 }
 return {id,path,size:blob.size};
}
async function galleryUrls(paths){
 if(!cloudAvailable()||navigator.onLine===false)return {};
 const stamp=accountStamp();
 const unique=[...new Set((Array.isArray(paths)?paths:[]).filter(p=>{
  try{return galleryValidatePath(p)&&true}catch(e){return false}
 }))].slice(0,100);
 if(!unique.length)return {};
 const {data,error}=await client.storage.from(GALLERY_BUCKET).createSignedUrls(unique,1800);
 if(!currentAccount(stamp))return {};
 if(error)throw error;
 return Object.fromEntries((data||[]).map((item,i)=>[unique[i],item?.signedUrl||'']));
}
async function galleryRemove(path){
 galleryEnsureReady();
 galleryValidatePath(path);
 const {error}=await client.storage.from(GALLERY_BUCKET).remove([path]);
 if(error)throw error;
 return true;
}
window.MANUCloud={
 init,markup:statusMarkup,
 isBusy:()=>busy,
 pauseForDemo:()=>{demoPaused=true;clearTimeout(timer);timer=null;},
 resumeAfterDemo:()=>{demoPaused=false;queueInspection();},
 galleryConnected,galleryUpload,galleryUrls,galleryRemove,
 displayName:()=>String(user?.user_metadata?.display_name||'').trim().slice(0,48),
 localSaved:()=>{if(!applying&&!demoStopped())schedulePush()},
 localRestored,
 async action(name){
  if(name==='cloud-upload')await push(true);
  else if(name==='cloud-download')await download();
  else if(name==='cloud-check')await inspect();
  else if(name==='cloud-backup')await cloudBackup();
  else if(name==='cloud-signout')await signOut();
  else if(name==='cloud-forgot'){
   const email=document.querySelector('#cloud-auth-form input[name="email"]')?.value||'';
   await requestPasswordReset(email);
  }else if(name==='cloud-send-reset')await requestPasswordReset(user?.email||'');
 }
};
})();
