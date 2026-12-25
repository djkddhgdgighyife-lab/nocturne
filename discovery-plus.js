'use strict';
// Extra provider metadata and visible, user-initiated player widgets only.
// No streaming audio is fetched or saved by this module.
let homeRussianTracks=[],homeRussianLoading=false,homeRussianError='',homeRussianUpdated=0;
const HOME_REFRESH_MS=15*60*1000;
let homeRefreshTimer=null,lastfmGeneration=0,lastfmLoading=false,lastfmRecLoading=false,lastfmChart=[],lastfmRecommendations=[],lastfmUpdated=0,lastfmChartError='',lastfmRecError='',lastfmBackoffUntil=0,lastfmLastAttempt=0,lastfmLastCall=0;
let widgetSeq=0;
function rankRussianRows(raw){
 const unique=ruUnique(raw).filter(t=>publicTrack(t)&&ruSignals(t)>0&&t.genre!=='Podcasts'&&t.genre!=='Audiobooks');
 // Audius search is requested with sort_method=popular. Use public play-count
 // metadata when available, otherwise preserve API ordering. This is not a
 // national or official Russian-language chart.
 const count=t=>Math.max(0,Number(t.play_count)||0);
 unique.sort((a,b)=>count(b)-count(a));
 let seen=new Map();
 return unique.filter(t=>{let k=t.user?.id||t.user?.name||t.id,n=seen.get(k)||0;seen.set(k,n+1);return n<3;}).slice(0,12);
}
function formatChartTime(ms){return new Date(ms).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});}
function renderHomeRussian(){
 if(!$('homeRussianList'))return;
 const status=$('homeRussianStatus'),refresh=$('refreshHomeRussian');
 refresh.disabled=homeRussianLoading;
 refresh.classList.toggle('refreshing',homeRussianLoading);
 let msg=homeRussianLoading?'Обновляем каталог…':homeRussianError?(homeRussianUpdated?'Последнее обновление '+formatChartTime(homeRussianUpdated)+' · '+homeRussianError:homeRussianError):homeRussianUpdated?'Обновлено в '+formatChartTime(homeRussianUpdated)+' · обновляется при открытии и каждые 15 мин':'Ожидаем каталог…';
 status.textContent=msg;status.dataset.kind=homeRussianError?'error':'';
 renderList($('homeRussianList'),homeRussianTracks.slice(0,8),'homeRussian',homeRussianLoading?['Загружаем популярное','Получаем реальные метаданные Audius.',null]:homeRussianError?['Каталог недоступен','Проверь интернет и нажми обновить.','refreshhome','Обновить']:['Треков пока нет','Попробуй русскоязычный поиск в каталоге.','openrussian','Открыть поиск']);
}
async function loadHomeRussian(force=false){
 if(homeRussianLoading||(!force&&homeRussianUpdated&&Date.now()-homeRussianUpdated<HOME_REFRESH_MS))return;
 if(!navigator.onLine){homeRussianError='Нет интернета';renderHomeRussian();return;}
 homeRussianLoading=true;homeRussianError='';renderHomeRussian();
 try{
  const result=await Promise.allSettled([
   requestAudius('/tracks/search',{query:'русский',sort_method:'popular',limit:35}),
   requestAudius('/tracks/search',{query:'russian',sort_method:'popular',limit:35}),
   requestAudius('/search/tags',{query:'russian',kind:'tracks',limit:35})
  ]);
  if(!result.some(r=>r.status==='fulfilled'))throw Error(result[0]?.reason?.message||'Audius временно недоступен');
  let list=rankRussianRows(result.filter(r=>r.status==='fulfilled').flatMap(r=>r.value));
  if(!list.length)throw Error('Нет публичных результатов');
  homeRussianTracks=mergeCatalog(list);homeRussianUpdated=Date.now();
 }catch(e){homeRussianError=safeText(e.message,150)||'Не удалось обновить';}
 finally{homeRussianLoading=false;renderHomeRussian();}
}
function lastfmKey(){
 let s=readLocal('lastfmApiKey','');return typeof s==='string'&&/^[a-f0-9]{32}$/i.test(s)?s:'';
}
function lastfmURL(s){try{let u=new URL(s);if(['http:','https:'].includes(u.protocol)&&['www.last.fm','last.fm'].includes(u.hostname)&&!u.username&&!u.password){u.protocol='https:';return u.href;}}catch{}return '';}
function lastfmSearchLink(title,artist){let u=new URL('https://www.last.fm/search');u.searchParams.set('q',[artist,title].filter(Boolean).join(' '));return u.href;}
function normalizeLastfm(value){return safeText(value,200).normalize('NFKC').toLocaleLowerCase('ru').replace(/[\p{P}\p{S}\s]/gu,'');}
function lastfmRow(t){
 let title=safeText(t?.name,200),artist=safeText(typeof t?.artist==='string'?t.artist:t?.artist?.name,160);
 if(!title||!artist)return null;
 return {id:normalizeLastfm(title)+'|'+normalizeLastfm(artist),title,artist,url:lastfmURL(t.url)||lastfmSearchLink(title,artist)};
}
async function requestLastfm(method,params={}){
 const key=lastfmKey();if(!key)throw Error('Подключи свой API key Last.fm в настройках.');if(Date.now()<lastfmBackoffUntil)throw Error('Last.fm просит подождать. Повтори попытку позже.');if(Date.now()-lastfmLastCall<1200)throw Error('Подожди секунду перед следующим запросом Last.fm.');lastfmLastCall=Date.now();
 if(!['geo.getTopTracks','track.getSimilar','artist.getSimilar','tag.getTopTracks'].includes(method))throw Error('Недопустимый запрос Last.fm');
 const u=new URL('https://ws.audioscrobbler.com/2.0/');
 u.searchParams.set('method',method);u.searchParams.set('api_key',key);u.searchParams.set('format','json');
 for(let [k,v] of Object.entries(params))if(v!==''&&v!==undefined)u.searchParams.set(k,String(v));
 let d=await fetchMetadata(u,'Last.fm');if(d.error){if(Number(d.error)===29){lastfmBackoffUntil=Date.now()+5*60*1000;throw Error('Достигнут лимит Last.fm. Попробуй через 5 минут.');}throw Error('Last.fm не подтвердил запрос. Проверь API key или доступность сервиса.');}
 return d;
}
function exactAudiusTrack(entry){
 const name=normalizeLastfm(entry.title),artist=normalizeLastfm(entry.artist);
 if(!name||!artist)return null;
 for(let t of catalogMap.values())if(isAudiusRef(t)&&isOnlineTrack(t)&&normalizeLastfm(t.title)===name&&normalizeLastfm(t.artist)===artist)return getTrack(t.id)||t;
 return null;
}
function renderLastfmRows(container,entries,context){
 container.replaceChildren();
 for(let [index,t] of entries.entries()){
  let row=elem('div','lastfm-result');let match=exactAudiusTrack(t);
  let title=elem('div','lastfm-title');title.append(elem('span','chart-index',String(index+1).padStart(2,'0')));
  let names=elem('div','external-meta');names.append(elem('strong','',t.title),elem('small','',t.artist+' · Last.fm'));title.append(names);row.append(title);
  if(match){row.append(trackRow(match,context));}
  else{
   let actions=elem('div','lastfm-actions'),find=button('Проверить Audius','','search','secondary small-action');
   find.removeAttribute('data-action');find.disabled=Boolean(t.loading);
   find.textContent=t.loading?'Ищем…':t.checked?'Повторить поиск':'Найти в Audius';find.addEventListener('click',()=>findLastfmMatch(t));
   let a=elem('a','external-link','Last.fm');a.href=t.url;a.target='_blank';a.rel='noopener noreferrer';
   actions.append(find,a);row.append(actions);
   if(t.matchStatus)row.append(elem('small','match-status',t.matchStatus));
  }
  container.append(row);
 }
}
function renderLastfmHome(){
 let section=$('lastfmHome');if(!section)return;
 section.hidden=!lastfmKey();
 if(!lastfmKey())return;
 $('lastfmHomeStatus').textContent=lastfmLoading?'Обновляем Last.fm…':lastfmChartError?lastfmChartError:lastfmUpdated?'Обновлено в '+formatChartTime(lastfmUpdated)+' · метаданные':'Ожидаем Last.fm';
 renderLastfmRows($('lastfmHomeList'),lastfmChart.slice(0,5),'lastfm');
}
function renderLastfmRecommendations(){
 if(!$('lastfmResults'))return;
 const on=!!lastfmKey();$('lastfmConnectInfo').hidden=on;$('lastfmForm').hidden=!on;
 const status=$('lastfmStatus');status.textContent=lastfmRecLoading?'Подбираем похожие треки…':lastfmRecError||(!on?'Требуется собственный API key':'Введи исполнителя и трек.');
 renderLastfmRows($('lastfmResults'),lastfmRecommendations,'lastfm');
}
async function findLastfmMatch(entry){
 if(entry.loading||!navigator.onLine)return;
 entry.loading=true;entry.matchStatus='';renderLastfmHome();renderLastfmRecommendations();
 try{
  let raw=await requestAudius('/tracks/search',{query:entry.artist+' '+entry.title,sort_method:'relevant',limit:25});mergeCatalog(raw);entry.checked=true;
  if(!exactAudiusTrack(entry))entry.matchStatus='Точное совпадение в публичном Audius не найдено. Открой источник.';
 }catch(e){entry.matchStatus=safeText(e.message,150)||'Не удалось проверить Audius.';}
 finally{entry.loading=false;renderLastfmHome();renderLastfmRecommendations();}
}
async function loadLastfmChart(force=false){
 const key=lastfmKey();if(!key||lastfmLoading)return;const now=Date.now();if(now<lastfmBackoffUntil||now-lastfmLastAttempt<5000)return;if(!force&&now-Math.max(lastfmUpdated,lastfmLastAttempt)<HOME_REFRESH_MS){if(!lastfmChart.length){lastfmChartError='Недавно запрашивали чарт. Нажми обновить для нового запроса.';renderLastfmHome();}return;}
 if(!navigator.onLine){lastfmChartError='Нет интернета';renderLastfmHome();return;}
 const generation=lastfmGeneration;lastfmLastAttempt=Date.now();writeLocal('lastfmChartAttempt',lastfmLastAttempt);lastfmLoading=true;lastfmChartError='';renderLastfmHome();
 try{
  let d=await requestLastfm('geo.getTopTracks',{country:'Russian Federation',limit:15});
  if(generation!==lastfmGeneration)return;
  let rows=Array.isArray(d?.tracks?.track)?d.tracks.track:Array.isArray(d?.toptracks?.track)?d.toptracks.track:[];
  let parsed=rows.map(lastfmRow).filter(Boolean);if(!parsed.length)throw Error('Last.fm не вернул записи чарта.');
  lastfmChart=[...new Map(parsed.map(t=>[t.id,t])).values()];lastfmUpdated=Date.now();
 }catch(e){if(generation===lastfmGeneration)lastfmChartError=safeText(e.message,150)||'Недоступно';}
 finally{if(generation===lastfmGeneration){lastfmLoading=false;renderLastfmHome();}}
}
async function loadLastfmRecommendations(){
 let artist=$('lastfmArtist').value.trim(),track=$('lastfmTrack').value.trim();
 if(!artist||!track){toast('Укажи название трека и исполнителя.');return;}
 if(!lastfmKey()||lastfmRecLoading)return;
 const generation=lastfmGeneration;lastfmRecLoading=true;lastfmRecError='';lastfmRecommendations=[];renderLastfmRecommendations();
 try{let d=await requestLastfm('track.getSimilar',{artist,track,limit:12,autocorrect:1});if(generation!==lastfmGeneration)return;
  let rows=Array.isArray(d?.similartracks?.track)?d.similartracks.track:[];lastfmRecommendations=[...new Map(rows.map(lastfmRow).filter(Boolean).map(t=>[t.id,t])).values()];
  if(!lastfmRecommendations.length)lastfmRecError='Похожие треки не найдены. Проверь написание.';
 }catch(e){if(generation===lastfmGeneration)lastfmRecError=safeText(e.message,150)||'Недоступно';}
 finally{if(generation===lastfmGeneration){lastfmRecLoading=false;renderLastfmRecommendations();}}
}
function updateLastfmSettings(){
 $('lastfmKey').value=lastfmKey();
 $('lastfmKeyStatus').textContent=lastfmKey()?'Ключ сохранён локально; доступ проверяется при запросе.':'Не подключён';
}
function saveLastfmKey(){
 const key=$('lastfmKey').value.trim();
 if(key&&!/^[a-f0-9]{32}$/i.test(key)){toast('Введи свой 32-символьный API key Last.fm, не Secret.');return;}
 lastfmGeneration++;lastfmLastAttempt=0;lastfmLastCall=0;lastfmBackoffUntil=0;writeLocal('lastfmChartAttempt',0);lastfmLoading=false;lastfmRecLoading=false;lastfmChart=[];lastfmRecommendations=[];lastfmUpdated=0;lastfmChartError='';lastfmRecError='';
 writeLocal('lastfmApiKey',key);updateLastfmSettings();renderLastfmHome();renderLastfmRecommendations();
 if(key){toast('API key сохранён. Проверяем Last.fm.');loadLastfmChart(true);}else toast('Last.fm отключён.');
}
function goLastfmSettings(){nav('settings');$('lastfmSettings')?.scrollIntoView({block:'start'});}
function refreshHomeCharts(force=false){loadRegionalChart(force);loadHomeRussian(force);loadLastfmChart(force);}
function beforeExternalWidget(){parkExternalPlayers();audio.pause();return widgetSeq;}
function parkExternalPlayers(){
 widgetSeq++;
 if(typeof parkSoundCloud==='function')parkSoundCloud();
 const band=$('bandcampPlayer');if(band?.querySelector('iframe')){band.replaceChildren();setStatus('bandcampStatus','Виджет остановлен. Для нового прослушивания открой ссылку ещё раз.');}
}
function bandcampEmbedURL(input){
 let value=String(input||'').trim();
 if(value.startsWith('<')){const m=value.match(/^<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);if(!m)return '';value=(m[1]||m[2]||'').replace(/&amp;/g,'&');}
 try{
  const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='bandcamp.com'||u.username||u.password||u.port)return '';
  const m=u.pathname.match(/^\/EmbeddedPlayer\/(album|track)=(\d{1,20})(?:\/|$)/);if(!m)return '';
  const kind=m[1],id=m[2];
  return 'https://bandcamp.com/EmbeddedPlayer/'+kind+'='+id+'/size=large/bgcol=333333/linkcol=9a86ff/tracklist='+(kind==='album'?'true':'false')+'/artwork=small/transparent=true/';
 }catch{return '';}
}
function loadBandcamp(){
 let url=bandcampEmbedURL($('bandcampInput').value);
 if(!url){setStatus('bandcampStatus','Скопируй официальный код Share / Embed или адрес bandcamp.com/EmbeddedPlayer/…');return;}
 beforeExternalWidget();let box=$('bandcampPlayer');box.replaceChildren();
 let iframe=elem('iframe','bandcamp-frame');iframe.src=url;iframe.title='Официальный видимый проигрыватель Bandcamp';iframe.referrerPolicy='no-referrer';iframe.loading='eager';
 box.append(iframe);setStatus('bandcampStatus','Нажми Play в виджете Bandcamp. Треки не добавляются в локальный плеер.');
}
function youtubeOfficialURL(value){
 let text=String(value||'').trim();if(!text)return 'https://www.youtube.com/';
 try{let u=new URL(text);if(u.protocol==='https:'&&!u.username&&!u.password&&['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(u.hostname)){
  let id=u.hostname==='youtu.be'?u.pathname.split('/')[1]:u.pathname==='/watch'?u.searchParams.get('v'):/^\/shorts\//.test(u.pathname)?u.pathname.split('/')[2]:'';
  if(/^[A-Za-z0-9_-]{11}$/.test(id||''))return 'https://www.youtube.com/watch?v='+id;
 }}catch{}
 let u=new URL('https://www.youtube.com/results');u.searchParams.set('search_query',text+' клип');return u.href;
}
function updateYoutubeLink(){$('youtubeLink').href=youtubeOfficialURL($('youtubeQuery').value);}
function setupExtraSources(){setupRegionalChart();
 $('refreshHomeRussian').addEventListener('click',()=>refreshHomeCharts(true));
 $('lastfmKeyForm').addEventListener('submit',e=>{e.preventDefault();saveLastfmKey();});
 $('lastfmForm').addEventListener('submit',e=>{e.preventDefault();loadLastfmRecommendations();});
 $('lastfmSettingsShortcut').addEventListener('click',goLastfmSettings);
 $('bandcampForm').addEventListener('submit',e=>{e.preventDefault();loadBandcamp();});
 $('youtubeQuery').addEventListener('input',updateYoutubeLink);updateYoutubeLink();
 updateLastfmSettings();renderLastfmHome();renderLastfmRecommendations();
 lastfmLastAttempt=Number(readLocal('lastfmChartAttempt',0))||0;loadHomeRussian(true);loadLastfmChart(false);
 clearInterval(homeRefreshTimer);homeRefreshTimer=setInterval(()=>{if(!document.hidden&&activeView==='home')refreshHomeCharts(false);},HOME_REFRESH_MS);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)parkExternalPlayers();else if(activeView==='home')refreshHomeCharts(false);});
 window.addEventListener('online',()=>{if(activeView==='home')refreshHomeCharts(true);});
 window.addEventListener('offline',()=>{homeRussianError='Нет интернета';renderHomeRussian();});
}
