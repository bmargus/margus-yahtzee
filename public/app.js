'use strict';
const $=id=>document.getElementById(id), PEOPLE=['Brad','Jarrett','Quinn'];
const UPPER=['ones','twos','threes','fours','fives','sixes'], LOWER=['threeKind','fourKind','fullHouse','smallStraight','largeStraight','yahtzee','chance'], CATS=[...UPPER,...LOWER];
const LABEL={ones:'Ones',twos:'Twos',threes:'Threes',fours:'Fours',fives:'Fives',sixes:'Sixes',threeKind:'Three of a kind',fourKind:'Four of a kind',fullHouse:'Full house',smallStraight:'Small straight',largeStraight:'Large straight',yahtzee:'Yahtzee',chance:'Chance'};
const PIPS={1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]};
const color={Brad:'#225faf',Jarrett:'#b63442',Quinn:'#25824f'};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cls=n=>n.toLowerCase();
const socket=io();
let state=null,me=localStorage.getItem('myName'), token=localStorage.getItem('myToken'),joined=false,pending=false,showScore=false,rollingUntil=0,rollTimer,toastTimer,specialTimer,special='',celebrateTimer,idleTimer,lastIdleKey='',voiceSource;
let soundOn=localStorage.getItem('yahtzeeSound')!=='off',ctx,master,voiceBuffers={},voiceLoading=false,themeGame=null,themeStarted=false,fadeTimer;
const theme=$('theme');
function active(){return state?.players[state.turn]}
function participants(){return state?.players||PEOPLE}
function seated(){return PEOPLE.filter(n=>state?.online[n])}
function allPlayingConnected(){return participants().every(n=>state?.online[n])}
function total(n){return state.totals[n]||0}
function mine(){return joined&&socket.connected&&state?.started&&!state.finished&&allPlayingConnected()&&active()===me}
function busy(){return pending||Date.now()<rollingUntil}
function toast(msg){$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500)}
function lobby(){return state&&!state.started&&!state.finished}
function syncTheme(force=false){
  if(!lobby()||!soundOn){
    if(!theme.paused&&!fadeTimer){fadeTimer=setInterval(()=>{theme.volume=Math.max(0,theme.volume-.1);if(theme.volume<=.01){theme.pause();clearInterval(fadeTimer);fadeTimer=null;theme.volume=.65}},65)}
    return;
  }
  if(themeGame!==state.gameNumber){themeGame=state.gameNumber;themeStarted=false;theme.currentTime=0}
  if(force&&theme.ended){theme.currentTime=0;themeStarted=false}
  if(!themeStarted||force){clearInterval(fadeTimer);fadeTimer=null;theme.volume=.65;theme.play().then(()=>{themeStarted=true;updateThemeButton()}).catch(()=>updateThemeButton())}
}
function updateThemeButton(){$('themePlay').hidden=!lobby()||!soundOn;$('themePlay').textContent=theme.paused?'♪ Play opening theme':'Ⅱ Pause opening theme'}
theme.addEventListener('ended',updateThemeButton);
theme.addEventListener('pause',updateThemeButton);
theme.addEventListener('play',updateThemeButton);
async function unlock(){
  try{
    if(!ctx){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;ctx=new AC();master=ctx.createGain();master.gain.value=soundOn?.65:0;master.connect(ctx.destination)}
    if(ctx.state==='suspended')await ctx.resume();
    if(!voiceLoading){voiceLoading=true;await Promise.all(PEOPLE.map(async n=>{try{let r=await fetch('/reminders/'+cls(n)+'.mp3');if(!r.ok)throw Error('clip');voiceBuffers[n]=await ctx.decodeAudioData(await r.arrayBuffer())}catch(e){console.warn('Reminder unavailable',n)}}))}
  }catch(e){}
}
document.addEventListener('pointerdown',e=>{unlock();if(lobby()&&!themeStarted&&!e.target.closest('#themePlay,#sound'))syncTheme()},{passive:true});
document.addEventListener('keydown',()=>{unlock();if(lobby()&&!themeStarted)syncTheme()});
function note(freq,t,len=.16,vol=.12,type='sine'){
  const o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(vol,t+.015);g.gain.exponentialRampToValueAtTime(.001,t+len);o.connect(g);g.connect(master);o.start(t);o.stop(t+len+.02)
}
function rattle(t,len=.09){
  const b=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*len),ctx.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3);
  const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();s.buffer=b;f.type='bandpass';f.frequency.value=1400+Math.random()*1600;f.Q.value=.8;g.gain.value=.43;s.connect(f);f.connect(g);g.connect(master);s.start(t);note(130+Math.random()*90,t,.07,.11,'triangle')
}
function sfx(kind){
  if(!soundOn||!ctx||ctx.state!=='running')return;
  const t=ctx.currentTime+.015;
  if(kind==='roll'){for(let i=0;i<8;i++)rattle(t+i*.054,.10)}
  else if(kind==='hold'){note(640,t,.075,.065,'triangle')}
  else if(kind==='score'){note(523,t,.15,.10,'triangle');note(659,t+.075,.18,.11,'triangle');note(784,t+.16,.23,.12,'triangle')}
  else if(kind==='alert'){note(740,t,.14,.09,'sine');note(990,t+.18,.2,.09,'sine')}
  else if(kind==='win'||kind==='yahtzee'){
    [523,659,784,1047].forEach((f,i)=>note(f,t+i*.105,.28,.15,'triangle'));
    [523,659,784,1047].forEach(f=>note(f,t+.48,.66,.11,'triangle'));
    if(kind==='win') [587,740,880,1175].forEach(f=>note(f,t+1.11,.65,.10,'triangle'))
  }
}
function speak(n){if(!soundOn||!ctx||ctx.state!=='running'||!voiceBuffers[n]){sfx('alert');return}try{voiceSource?.stop()}catch{}voiceSource=ctx.createBufferSource();voiceSource.buffer=voiceBuffers[n];voiceSource.connect(master);voiceSource.start()}
function stopVoice(){try{voiceSource?.stop()}catch{}voiceSource=null}
function soundSetting(){
  $('sound').textContent=soundOn?'♪ Sound on':'♪ Sound off';$('sound').setAttribute('aria-pressed',String(soundOn));if(master)master.gain.value=soundOn?.65:0;syncTheme();updateThemeButton()
}
$('sound').onclick=()=>{soundOn=!soundOn;localStorage.setItem('yahtzeeSound',soundOn?'on':'off');if(!soundOn){theme.pause();stopVoice()}else{unlock();if(lobby()&&!theme.ended)syncTheme(true)}soundSetting()};
$('themePlay').onclick=()=>{unlock();if(theme.paused)syncTheme(true);else{themeStarted=true;theme.pause()}};
function call(event,payload={},done){
  if(!joined||!socket.connected||pending)return;pending=true;render();
  socket.timeout(5000).emit(event,payload,(err,res)=>{pending=false;if(err||!res?.ok)toast(err?'Connection timed out. Please try again.':res?.message||'Try again.');else if(done)done(res);render()})
}
function join(n,auto=false){
  if(pending||!socket.connected)return;pending=true;$('joinError').hidden=true;render();
  socket.timeout(5000).emit('join',{name:n,token:n===me?token:null},(err,res)=>{
    pending=false;
    if(!err&&res?.ok){me=res.name;token=res.token;joined=true;localStorage.setItem('myName',me);localStorage.setItem('myToken',token);syncTheme()}
    else{joined=false;if(auto){localStorage.removeItem('myName');localStorage.removeItem('myToken');me=null;token=null}$('joinError').textContent=err?'Connection timed out.':res?.message||'Unable to join';$('joinError').hidden=false}render();scheduleIdle()
  })
}
socket.on('connect',()=>{render();if(PEOPLE.includes(me))join(me,true)});
socket.on('disconnect',()=>{joined=false;pending=false;clearTimeout(idleTimer);stopVoice();lastIdleKey='';render()});
function calcScore(cat,dice){const counts=[0,0,0,0,0,0,0];dice.forEach(x=>counts[x]++);const sum=dice.reduce((a,b)=>a+b,0),u=new Set(dice),has=a=>a.every(x=>u.has(x));if(UPPER.includes(cat)){const n=UPPER.indexOf(cat)+1;return counts[n]*n}if(cat==='threeKind')return counts.some(n=>n>=3)?sum:0;if(cat==='fourKind')return counts.some(n=>n>=4)?sum:0;if(cat==='fullHouse')return counts.includes(3)&&counts.includes(2)?25:0;if(cat==='smallStraight')return [[1,2,3,4],[2,3,4,5],[3,4,5,6]].some(has)?30:0;if(cat==='largeStraight')return [[1,2,3,4,5],[2,3,4,5,6]].some(has)?40:0;if(cat==='yahtzee')return counts.includes(5)?50:0;return sum}
function five(dice){return dice.every(v=>v===dice[0])}
function allowed(cat){if(!mine()||state.rolls===0||state.scores[me][cat]!==null)return false;const s=state.scores[me],d=state.dice;if(!five(d)||s.yahtzee!==50)return true;const match=UPPER[d[0]-1];if(s[match]===null)return cat===match;if(LOWER.some(c=>s[c]===null))return LOWER.includes(cat);return true}
function points(cat){if(five(state.dice)&&state.scores[me].yahtzee===50&&['fullHouse','smallStraight','largeStraight'].includes(cat))return {fullHouse:25,smallStraight:30,largeStraight:40}[cat];return calcScore(cat,state.dice)}
function specialEvent(msg){special=msg;clearTimeout(specialTimer);specialTimer=setTimeout(()=>{special='';render()},4300);render()}
function fireworks(){
  const palette=['#ffce61','#ff6e83','#69bafa','#97efae','#e2a6ff','#fff2ca'];
  const bursts=[[15,23,0],[85,25,.22],[28,70,.48],[72,72,.7],[50,12,1.05],[11,62,1.35],[89,59,1.55],[33,32,1.9],[67,33,2.1]];
  const scale=Math.min(1,innerWidth/700,innerHeight/550);
  return bursts.map(([x,y,delay],index)=>{
    let sparks='';
    for(let i=0;i<28;i++){
      const angle=i/28*Math.PI*2+Math.random()*.12;
      const r=(80+Math.random()*110)*scale;
      const shade=palette[(index+Math.floor(i/14))%palette.length];
      sparks+='<i class="firework-star" style="--x:'+x+'%;--y:'+y+'%;--c:'+shade+';--delay:'+delay+'s;--dx:'+Math.cos(angle)*r+'px;--dy:'+Math.sin(angle)*r+'px;--angle:'+angle+'rad"></i>';
    }
    return sparks;
  }).join('');
}
function celebrate(title,sub,kind='bonus'){
  const big=kind==='yahtzee';
  // Don't let a quick score erase the five-of-a-kind fireworks.
  if(kind==='bonus'&&!$('celebration').hidden&&$('celebration').classList.contains('jackpot')){
    $('celebrationSub').textContent=sub;return;
  }
  clearTimeout(celebrateTimer);$('celebrationText').textContent=title;$('celebrationSub').textContent=sub;$('celebration').hidden=false;$('celebration').classList.toggle('jackpot',big);$('confetti').classList.toggle('fireworks',big);
  let html='';for(let i=0;i<64;i++){let a=Math.random()*Math.PI*2,r=100+Math.random()*350;html+='<i class="spark" style="--x:'+ (25+Math.random()*50)+'%;--y:'+(20+Math.random()*25)+'%;--c:'+['#ffcf59','#fff4c9','#f9a72d','#43ad76','#5ca6ef','#ef5275'][i%6]+';--delay:'+Math.random()*.3+'s;--dx:'+Math.cos(a)*r+'px;--dy:'+Math.sin(a)*r+'px"></i>'}
  $('confetti').innerHTML=big?fireworks():html;sfx(kind==='bonus'?'yahtzee':kind);celebrateTimer=setTimeout(()=>{$('celebration').hidden=true;$('confetti').replaceChildren();$('confetti').classList.remove('fireworks')},big?4200:kind==='win'?3500:2300)
}
function scheduleIdle(){
  const key=joined&&socket.connected&&state?.started&&!state.finished&&participants().includes(me)&&allPlayingConnected()?state.gameNumber+':'+state.revision:'';
  if(key===lastIdleKey)return;clearTimeout(idleTimer);stopVoice();lastIdleKey=key;if(!key)return;
  idleTimer=setTimeout(()=>{if(lastIdleKey!==key)return;let n=active();specialEvent(n+', we’re waiting for you to take your turn!');speak(n)},30000)
}
socket.on('state',s=>{
  const prev=state,same=prev&&prev.gameNumber===s.gameNumber,changed=same&&s.revision!==prev.revision;state=s;
  if(!same){showScore=false;rollingUntil=0;special='';clearTimeout(rollTimer);clearTimeout(specialTimer);clearTimeout(celebrateTimer);$('celebration').hidden=true;$('celebration').classList.remove('jackpot');$('confetti').classList.remove('fireworks');$('confetti').replaceChildren()}
  if(changed){
    special='';
    if(s.turn===prev.turn&&s.rolls>prev.rolls&&!s.finished){
      rollingUntil=Date.now()+570;sfx('roll');clearTimeout(rollTimer);const number=s.gameNumber,rev=s.revision;
      rollTimer=setTimeout(()=>{rollingUntil=0;render();if(state.gameNumber===number&&state.revision===rev&&five(s.dice))celebrate('YAHTZEE!',s.players[s.turn]+' rolled five of a kind!','yahtzee')},570)
    }else if(s.lastScored&&s.records?.length>prev.records?.length){
      const r=s.lastScored,n=r.player;
      if(s.finished){let top=Math.max(...s.players.map(total)),w=s.players.filter(n=>total(n)===top);celebrate(w.length>1?'A tie!':w[0]+' wins!',top+' points','win');showScore=false}
      else if(r.bonus){celebrate('+100!',n+' earned a Yahtzee bonus!')}
      else if(prev.upper[n]<63&&s.upper[n]>=63){celebrate('+35 points!',n+' earned the upper-section bonus!')}
      else{if(prev.upper[n]<54&&s.upper[n]>=54&&s.upper[n]<63){specialEvent(n+' is just '+(63-s.upper[n])+' points from the upper bonus!');sfx('alert')}else sfx('score')}
    }else if(s.turn===prev.turn&&s.held.some((v,i)=>v!==prev.held[i]))sfx('hold')
  }
  syncTheme();render();scheduleIdle()
});
function renderLobby(){
  const ready=seated(),taken=ready.length,ongoing=state&&(state.started||state.finished);
  $('lobbyCount').textContent=state?(ongoing?'Game '+state.gameNumber+' • '+state.players.join(' & '):taken+' of 3 players connected'):'Connecting to the table…';
  $('choices').innerHTML=PEOPLE.map(n=>'<button class="namechoice '+cls(n)+(joined&&me===n?' selected':'')+'" data-name="'+n+'" '+((!state||!socket.connected||pending||joined||state.online[n])?'disabled':'')+'><span class="initial">'+n[0]+'</span><strong>'+n+'</strong><small>'+(joined&&me===n?'YOU':state?.online[n]?'CONNECTED':'CHOOSE')+'</small></button>').join('');
  $('waitText').textContent=ongoing?'Choose your name to reconnect or watch the current game.':!joined?'Each player picks his own name. Two or three can play.':taken===3?'Everyone is here. Ready to roll?':taken===2?ready.join(' and ')+' are ready. Start now, or wait for the third player.':'You’re in! Waiting for one or two more players.';
  $('start').hidden=!(joined&&lobby()&&taken>=2);$('start').textContent='Start '+taken+'-player game';$('start').disabled=busy();updateThemeButton()
}
function renderGame(){
  const n=active(),players=participants(),can=mine()&&!busy(),scores=state.scores,finished=state.finished;
  const missing=players.filter(p=>!state.online[p]),watching=!players.includes(me);
  $('round').textContent=state.round+' / 13';$('roundTrack').innerHTML=Array.from({length:13},(_,i)=>'<i class="'+(i<(finished?13:state.round-1)?'filled':'')+'"></i>').join('');
  const remaining=players.reduce((sum,p)=>sum+CATS.filter(c=>scores[p][c]===null).length,0);
  const finalRound=!finished&&state.round===13, lastTurn=finalRound&&remaining===1;
  $('playtop').className='playtop '+cls(n)+(finalRound?' final-round':'')+(lastTurn?' last-turn':'');
  $('roundLabel').textContent=finalRound?'Final':'Round';
  $('turnHeading').textContent=finished?'Game complete':lastTurn?'LAST TURN OF THE GAME!':finalRound?'FINAL TURN!':missing.length?'Game paused':n===me?'You’re up!':'Now playing';$('turn').textContent=finished?'Final scores':n+"'s turn";
  $('rolls').innerHTML=[1,2,3].map(i=>'<span class="roll-dot '+(i<=state.rolls?'used':i===state.rolls+1?'next':'')+'">'+i+'</span>').join('');
  const canHold=can&&state.rolls>0&&state.rolls<3;
  $('dice').innerHTML=state.dice.map((v,i)=>'<div class="die-wrap"><button type="button" data-die="'+i+'" class="die '+(state.held[i]?'held':'')+(state.rolls===0?' idle':'')+(rollingUntil>Date.now()&&!state.held[i]?' rolling':'')+'" style="--i:'+i+'" '+(!canHold?'disabled':'')+' aria-label="Die '+(i+1)+': '+(state.rolls===0?'not rolled':v)+(state.held[i]?', held':'')+'" aria-pressed="'+state.held[i]+'">'+Array.from({length:9},(_,j)=>PIPS[v].includes(j)&&state.rolls>0?'<span class="dot"></span>':'<span></span>').join('')+'</button><span class="hold-label">'+(state.held[i]?'HELD':'&nbsp;')+'</span></div>').join('');
  $('trayLabel').textContent=state.rolls===0?'Roll all five dice':state.held.filter(Boolean).length+' of 5 dice held';
  $('hint').textContent=finished?'All 13 rounds complete.':missing.length?'Waiting for '+missing.join(' and ')+' to reconnect.':watching?'You’re watching. Join the next game.':!mine()?'Waiting for '+n+' to play.':busy()?'Rolling…':state.rolls===0?'Roll the dice to begin your turn.':state.rolls===3?'Choose a score to finish your turn.':'Hold any dice, roll again, or choose a score.';
  $('roll').disabled=!can||state.rolls>=3||(state.rolls>0&&state.held.every(Boolean));$('roll').textContent=state.rolls===0?'Roll dice':state.rolls===3?'No rolls left':'Roll again ('+(3-state.rolls)+' left)';
  $('clear').disabled=!canHold||!state.held.some(Boolean);
  $('event').className='event'+(special?' special':'');const r=state.lastScored;$('event').textContent=special||(state.finished?'Game complete!':r?r.player+' scored '+r.points+(r.bonus?' + '+r.bonus+' bonus':'')+' in '+LABEL[r.category]+'.':state.lastEvent);
  $('bonusBars').innerHTML=players.map(p=>'<div class="bonus-line '+cls(p)+(state.upper[p]>=63?' earned':'')+'"><strong>'+p+'</strong><div class="bonus-meter" role="progressbar" aria-label="'+p+' upper-section bonus" aria-valuemin="0" aria-valuemax="63" aria-valuenow="'+Math.min(63,state.upper[p])+'"><i style="width:'+Math.min(100,state.upper[p]/63*100)+'%"></i></div><span>'+(state.upper[p]>=63?'✓ +35':state.upper[p]+' / 63')+'</span></div>').join('');
  $('scoreHelp').textContent=finished?'Final scores':mine()&&state.rolls>0?'Click a highlighted score to bank it.':'Highlighted scores appear after your roll.';
  $('scoreTable').classList.toggle('two-player',players.length===2);
  $('scoreHeads').innerHTML='<th>Category</th>'+players.map(p=>'<th id="head-'+p+'" class="player-col '+cls(p)+'">'+p+'</th>').join('');
  players.forEach(p=>{const h=$('head-'+p);h.className='player-col '+cls(p)+(!finished&&p===n?' active-col':'');h.textContent=p;h.title=state.online[p]?(p===me?'You':'Connected'):'Offline';if(!finished&&!state.online[p]){const tag=document.createElement('small');tag.className='seat-offline';tag.textContent='Offline';h.append(tag)}});
  function row(label,values,kind='summary'){return '<tr class="'+kind+'"><th scope="row">'+label+'</th>'+players.map(p=>'<td class="player-col '+cls(p)+(p===n&&!finished?' active-col':'')+'">'+values(p)+'</td>').join('')+'</tr>'}
  function section(name,lower=false){return '<tr class="section'+(lower?' lower':'')+'"><th colspan="'+(players.length+1)+'">'+name+'</th></tr>'}
  function category(c){return row(LABEL[c],p=>scores[p][c]!==null?'<span class="value">'+scores[p][c]+'</span>':p===me&&allowed(c)?'<button class="scorebtn '+(points(c)===0?'zero':'')+'" data-category="'+c+'" '+(can?'':'disabled')+' aria-label="Score '+points(c)+' in '+LABEL[c]+'">'+points(c)+'</button>':'<span class="dash">—</span>','category')}
  $('scorebody').innerHTML=section('Upper section')+UPPER.map(category).join('')+row('Upper subtotal',p=>state.upper[p])+row('Upper bonus',p=>state.bonuses[p]?'<span class="bonus-achieved">+35</span>':'—')+section('Lower section',true)+LOWER.map(category).join('')+row('Yahtzee bonuses',p=>state.yahtzeeBonuses?.[p]||'—')+row('TOTAL',p=>total(p),'grand');
  $('showResults').hidden=!finished
}
function renderResults(){
  const players=participants(),ranked=[...players].sort((a,b)=>total(b)-total(a)),top=total(ranked[0]),w=ranked.filter(n=>total(n)===top);
  $('winner').textContent=w.length===1?w[0]+' wins!':'It’s a tie!';$('winSubtitle').textContent=w.length===1?top+' points'+(total(ranked[1])===top?'':' • '+(top-total(ranked[1]))+' point winning margin'):w.join(' & ')+' • '+top+' points each';
  $('endScores').classList.toggle('two-player',players.length===2);
  $('endScores').innerHTML=ranked.map(n=>'<div class="end-card '+cls(n)+(w.includes(n)?' winning':'')+'">'+n+'<strong>'+total(n)+'</strong></div>').join('');
  const records=state.records||[],trend=state.trend||[];
  const high=Math.max(100,Math.ceil(Math.max(...players.map(total),...trend.flatMap(r=>players.map(n=>r.totals[n])))/100)*100);
  if(trend.length>=2){
    const X=r=>49+r*50,Y=v=>240-v/high*205;
    let svg='<svg viewBox="0 0 725 270" role="img" aria-label="Cumulative scores after each completed round">';
    for(let i=0;i<=4;i++){const y=Y(i*high/4);svg+='<line x1="49" x2="699" y1="'+y+'" y2="'+y+'" stroke="#dde3ec"/><text x="40" y="'+(y+4)+'" text-anchor="end" font-size="11" fill="#53627b">'+Math.round(i*high/4)+'</text>'}
    for(let i=0;i<=13;i++)svg+='<text x="'+X(i)+'" y="257" text-anchor="middle" font-size="11" fill="#53627b">'+i+'</text>';
    players.forEach(n=>{svg+='<polyline fill="none" stroke="'+color[n]+'" stroke-width="3.5" stroke-linejoin="round" points="'+trend.map(r=>X(r.round)+','+Y(r.totals[n])).join(' ')+'"/>'+trend.map(r=>'<circle cx="'+X(r.round)+'" cy="'+Y(r.totals[n])+'" r="3" fill="'+color[n]+'"><title>'+n+', round '+r.round+': '+r.totals[n]+'</title></circle>').join('')});svg+='</svg><div class="legend">'+players.map(n=>'<span class="'+cls(n)+'"><i></i>'+n+'</span>').join('')+'</div>';$('trendChart').innerHTML=svg
  }else $('trendChart').textContent='Score progression is unavailable for this game.';
  $('trendNote').textContent=trend.length<14?'Only rounds recorded by this version are shown.':'Cumulative points, including earned bonuses, after every completed round.';
  const rows=[['Upper subtotal',n=>state.upper[n]],['Upper bonus',n=>state.bonuses[n]],['Extra Yahtzee points',n=>state.yahtzeeBonuses?.[n]||0],['Zero-point categories',n=>CATS.filter(c=>state.scores[n][c]===0).length],['Best category score',n=>Math.max(...CATS.map(c=>state.scores[n][c]||0))],['Five-of-a-kind turns',n=>records.some(r=>r.player===n)?records.filter(r=>r.player===n&&r.rolledYahtzee).length:'—'],['Average rolls per turn',n=>{const r=records.filter(r=>r.player===n);return r.length?(r.reduce((a,x)=>a+x.rolls,0)/r.length).toFixed(2):'—'}],['Scored after one roll',n=>records.some(r=>r.player===n)?records.filter(r=>r.player===n&&r.rolls===1).length:'—']];
  $('stats').innerHTML='<table class="stats-table"><thead><tr><th>Statistic</th>'+players.map(n=>'<th class="'+cls(n)+'" style="color:'+color[n]+'">'+n+'</th>').join('')+'</tr></thead><tbody>'+rows.map(([label,f])=>'<tr><th scope="row">'+label+'</th>'+players.map(n=>'<td class="'+cls(n)+'">'+f(n)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  $('statsNote').textContent=records.length<13*players.length?'Roll-based statistics cover only the turns recorded by this version.':'';$('newGame').disabled=pending||!joined||!socket.connected
}
function render(){
  $('connection').textContent=socket.connected?'● Connected':'○ Connecting…';$('connection').classList.toggle('offline',!socket.connected);
  const board=joined&&state&&(state.started||state.finished),watching=board&&!participants().includes(me);
  $('identity').hidden=!joined;$('identity').textContent=joined?(watching?'Watching as ':'Playing as ')+me:'';$('identity').className='identity-small '+(joined?cls(me):'');
  $('endCurrent').hidden=!(board&&state.host===me&&!state.finished);
  $('leaveSeat').hidden=!(joined&&state&&(!board||watching||state.finished));$('leaveSeat').disabled=busy();
  $('lobby').hidden=!!board;$('game').hidden=!board||(state.finished&&!showScore);$('results').hidden=!board||!state.finished||showScore;
  if(!board)renderLobby();else if(state.finished&&!showScore)renderResults();else renderGame();
  updateThemeButton()
}
$('choices').addEventListener('click',e=>{let b=e.target.closest('[data-name]');if(b)join(b.dataset.name)});
$('dice').addEventListener('click',e=>{let b=e.target.closest('[data-die]');if(b&&!busy())call('hold',{index:Number(b.dataset.die)})});
$('scorebody').addEventListener('click',e=>{let b=e.target.closest('[data-category]');if(b&&!busy()&&allowed(b.dataset.category))call('score',{category:b.dataset.category})});
$('start').onclick=()=>call('startGame',{players:seated()});
$('leaveSeat').onclick=()=>call('leaveSeat',{},()=>{joined=false;me=null;token=null;localStorage.removeItem('myName');localStorage.removeItem('myToken');scheduleIdle()});
$('roll').onclick=()=>{if(!busy()&&mine())call('roll')};
$('clear').onclick=()=>{if(!busy()&&mine())call('releaseAll')};
$('newGame').onclick=()=>call('newGame');
$('endCurrent').onclick=()=>{if(confirm('End the current game and return to player selection?'))call('endGame')};
$('viewScore').onclick=()=>{showScore=true;render()};$('showResults').onclick=()=>{showScore=false;render()};
$('rules').onclick=()=>$('rulesDialog').showModal();$('closeRules').onclick=()=>$('rulesDialog').close();
soundSetting();render();
