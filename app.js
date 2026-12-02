'use strict';
const $ = id => document.getElementById(id);
const esc = x => String(x??'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = x => Number(x||0).toLocaleString('zh-CN');
const state = {data:null,all:[],rows:[],range:'12',filters:{city:'全部城市',cuisine:'全部菜系',year:'全部年份'},busy:false};
const round = x => Number(x).toFixed(2);
function average(rows){return rows.length ? rows.reduce((s,r)=>s+Number(r.rating),0)/rows.length : 0}
function group(rows,key){let map=new Map();for(let r of rows){let k=typeof key==='function'?key(r):r[key];if(!map.has(k))map.set(k,[]);map.get(k).push(r)}return [...map].map(([name,items])=>({name,items,count:items.length,avg:average(items)}))}
function getRows(filters){return state.all.filter(r => (filters.city==='全部城市'||r.city===filters.city)&&(filters.cuisine==='全部菜系'||r.cuisine===filters.cuisine)&&(filters.year==='全部年份'||r.date.startsWith(filters.year)))}
function updateFilters(patch){Object.assign(state.filters,patch);for(let k of ['city','cuisine','year'])$(k+'-select').value=state.filters[k];update()}
function flash(text){let el=$('toast');el.textContent=text;el.style.display='block';clearTimeout(flash.timer);flash.timer=setTimeout(()=>{el.style.display='none'},2700)}
function update(){state.rows=getRows(state.filters);cityGuide.update();drawKpis();drawRanking();drawRating();drawCities();drawRestaurants();drawTopics();syncTimeline();loadMatrix();}
function drawKpis(){let rs=state.rows,n=rs.length,stars=average(rs),good=rs.filter(r=>+r.rating>=4).length;
 $('kpi-count').textContent=fmt(n);$('kpi-rating').textContent=n?stars.toFixed(2):'—';$('kpi-positive').textContent=n?(good/n*100).toFixed(1)+'%':'—';$('kpi-cuisines').textContent=new Set(rs.map(r=>r.cuisine)).size;
 let g=group(rs,'cuisine').filter(v=>v.count>=Math.max(8,Math.ceil(n*.008))).sort((a,b)=>b.avg-a.avg||b.count-a.count);
 if(!g.length){$('spotlight-name').textContent='样本不足';$('spotlight-score').textContent='—';$('spotlight-note').textContent='扩大时间或城市范围，可以看到更多可比结果。';return}
 $('spotlight-name').textContent=g[0].name;$('spotlight-score').textContent=g[0].avg.toFixed(2)+' ★';$('spotlight-note').textContent=`共 ${fmt(g[0].count)} 条相关评论。仅代表当前历史样本中的平均口碑。`;
}
function monthlyData(rows=state.rows){let mm=new Map();for(let r of rows){let key=r.date.slice(0,7);if(!mm.has(key))mm.set(key,[]);mm.get(key).push(r)}let keys=[...mm.keys()].sort();return keys.map(key=>({month:key,items:mm.get(key),n:mm.get(key).length,rating:average(mm.get(key))}))}
function drawTrend(){let full=monthlyData().slice(0, Number($("trend-time").value)),show=state.range==='all'?full:full.slice(-Number(state.range));let el=$('trend-chart');if(!show.length){el.innerHTML='<p class="card-description" style="padding:100px 0;text-align:center">当前筛选下没有带日期的评论。</p>';drawChange(full);return}
 const dimension=$('trend-dimension').value, peer=$('trend-peer').value;
 const compare=peer ? new Map(monthlyData(getRows({...state.filters,[dimension]:peer})).map(month=>[month.month,month.rating])) : new Map();
 const comparisonValues=show.map(month=>compare.get(month.month)).filter(value=>value!==undefined);
 $('trend-peer-legend').hidden=!peer;
 $('trend-peer-name').textContent=peer+(comparisonValues.length?' · 平均评分':' · 所示月份无评论');
 const W=960,H=285,L=48,R=65,T=20,B=39;let lo=Math.min(...show.map(x=>x.rating),...comparisonValues),hi=Math.max(...show.map(x=>x.rating),...comparisonValues);let minY=Math.max(1,Math.floor((lo-.22)*2)/2),maxY=Math.min(5,Math.ceil((hi+.22)*2)/2);if(maxY-minY<.7){minY=Math.max(1,minY-.35);maxY=Math.min(5,maxY+.35)}
 const maxN=Math.max(...show.map(x=>x.n),1);let X=i=>L+(W-L-R)*(show.length===1?.5:i/Math.max(1,show.length-1)),Y=v=>H-B-(v-minY)/Math.max(.1,maxY-minY)*(H-T-B),V=n=>H-B-n/maxN*54;
 let grid=Array.from({length:5},(_,i)=>{let yy=T+(H-T-B)*i/4;let score=maxY-i*(maxY-minY)/4;return `<path class="gridline" d="M${L} ${yy} H${W-R}"/><text class="axis-text" x="${L-12}" y="${yy+5}" text-anchor="end">${score.toFixed(1)}</text>`}).join('');
 let showIdx=new Set([0,show.length-1]);for(let i=0;i<show.length;i+=Math.max(1,Math.ceil(show.length/7)))showIdx.add(i);
 let labels=show.map((v,i)=>showIdx.has(i)?`<text class="axis-text" x="${X(i)}" y="${H-9}" text-anchor="middle">${esc(v.month.slice(2))}</text>`:'').join('');
 let bars=show.map((v,i)=>{let bw=Math.min(22,(W-L-R)/show.length*.5);return `<rect class="trend-vol" x="${X(i)-bw/2}" y="${V(v.n)}" width="${bw}" height="${H-B-V(v.n)}" rx="3"/>`}).join('');
 let line=show.map((v,i)=>`${i?'L':'M'}${X(i).toFixed(1)} ${Y(v.rating).toFixed(1)}`).join(' ');
 let path=`M${X(0)} ${H-B} L${show.map((v,i)=>`${X(i)} ${Y(v.rating)}`).join(' L')} L${X(show.length-1)} ${H-B}Z`;
 let penDown=false;
 const overlay=show.map((month,index)=>{
   const score=compare.get(month.month);
   if(score===undefined){penDown=false;return '';}
   const segment=(penDown?'L':'M')+X(index)+' '+Y(score);
   penDown=true;
   return segment;
 }).join(' ');
 const comparisonDots=show.map((month,index)=>{
   const score=compare.get(month.month);
   return score===undefined?'':`<circle class="peer-point" cx="${X(index)}" cy="${Y(score)}" r="3"><title>${esc(peer)} · ${month.month} · ${score.toFixed(2)} 星</title></circle>`;
 }).join('');
 let dots=show.map((v,i)=>`<circle class="trend-point" data-i="${i}" cx="${X(i)}" cy="${Y(v.rating)}" r="5.2"/>`).join('');
 el.innerHTML=`<svg role="img" aria-label="历史餐饮评论月度平均分折线图" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="areaM" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7bd8ba" stop-opacity=".22"/><stop offset="1" stop-color="#7bd8ba" stop-opacity="0"/></linearGradient></defs>${grid}${bars}<path d="${path}" fill="url(#areaM)"/><path class="trend-line" d="${line}"/><path class="peer-line" d="${overlay}"/>${comparisonDots}${dots}${labels}<text class="axis-text" x="${W-R+8}" y="${H-B}" text-anchor="start">0</text><text class="axis-text" x="${W-R+8}" y="${H-B-50}" text-anchor="start">${maxN}</text></svg><div class="trend-tooltip" id="trend-tip" hidden></div>`;
 $('trend-caption').textContent=`${show[0].month} — ${show.at(-1).month} · 历史样本`;
 let tip=$('trend-tip');el.querySelectorAll('circle[data-i]').forEach(dot=>{let v=show[Number(dot.dataset.i)];dot.addEventListener('pointerenter',()=>{tip.hidden=false;tip.innerHTML=`<strong>${v.month}</strong><div>平均评分 ${v.rating.toFixed(2)} ★</div><div>评论 ${fmt(v.n)} 条</div>`});dot.addEventListener('pointermove',e=>{let b=el.getBoundingClientRect();tip.style.left=Math.min(Math.max(e.clientX-b.left+15,5),b.width-180)+'px';tip.style.top=Math.max(5,e.clientY-b.top-83)+'px'});dot.addEventListener('pointerleave',()=>tip.hidden=true)});
 drawChange(full);
}
function drawChange(months){let current=months.slice(-3),prev=months.slice(-6,-3),n1=current.reduce((s,v)=>s+v.n,0),n0=prev.reduce((s,v)=>s+v.n,0);let value=$('change-score'),name=$('change-label'),desc=$('change-explain');value.classList.remove('down');if(!n1||!n0){value.textContent='—';name.textContent='暂时无法比较';desc.textContent='需要连续的前后两段历史评论记录，才能计算变化。';return}
 let recent=current.reduce((s,v)=>s+v.rating*v.n,0)/n1,earlier=prev.reduce((s,v)=>s+v.rating*v.n,0)/n0,delta=recent-earlier;
 value.textContent=(delta>0?'+':'')+delta.toFixed(2)+' ★';if(delta<-.025)value.classList.add('down');name.textContent=Math.abs(delta)<.05?'变化不明显':delta>0?'口碑略有上升':'口碑有所下降';
 desc.textContent=`前段时间 ${earlier.toFixed(2)} 分（${fmt(n0)} 条），最近 ${recent.toFixed(2)} 分（${fmt(n1)} 条）。${Math.min(n0,n1)<15?'其中一段评论数量较少，结论需要谨慎看待。':'建议结合具体评论内容进一步判断。'}`;
}
function drawRanking() {
  const metric = $('ranking-metric').value;
  const limit = Number($('ranking-limit').value);
  let cuisines = group(state.rows, 'cuisine').map(item => ({
    ...item, restaurants: new Set(item.items.map(row=>row.business_id).filter(Boolean)).size
  }));
  if (metric === 'avg') cuisines = cuisines.filter(item => item.count >= Math.max(6, Math.ceil(state.rows.length*.006)));
  if (metric === 'restaurants') cuisines = cuisines.filter(item => item.restaurants);
  cuisines.sort((a,b) => b[metric]-a[metric] || b.count-a.count || a.name.localeCompare(b.name));
  const max = metric === 'avg' ? 5 : Math.max(1, ...cuisines.map(item=>item[metric]));
  $('ranking').innerHTML = cuisines.slice(0,limit).map((item,index) => {
    const active = state.filters.cuisine === item.name;
    const value = metric === 'avg' ? item.avg.toFixed(2)+' ★' : fmt(item[metric]);
    return `<button type="button" class="rank-row ${active?'active':''}" data-name="${esc(item.name)}" aria-pressed="${active}"><span class="rank-no">${String(index+1).padStart(2,'0')}</span><span class="rank-name">${esc(item.name)}</span><span class="rank-track"><i style="width:${100*item[metric]/max}%"></i></span><span class="rank-score">${value}</span><span class="rank-count">${fmt(item.count)} 条</span></button>`;
  }).join('') || '<p class="card-description">当前范围没有符合此指标的样本。</p>';
  $('ranking').querySelectorAll('[data-name]').forEach(button => button.addEventListener('click', () => {
    updateFilters({cuisine:state.filters.cuisine===button.dataset.name?'全部菜系':button.dataset.name});
  }));
}
function drawRating() {
  const n = state.rows.length;
  const [city, cuisine, year] = ['city','cuisine','year'].map(key => state.filters[key]);
  $('review-scope').textContent = `${city} · ${cuisine} · ${year}（${fmt(n)} 条评论）`;
  const first = state.rows[0]?.date.slice(0,7);
  const last = state.rows.at(-1)?.date.slice(0,7);
  $('rating-scope').textContent = n
    ? `${first === last ? first : first+' 至 '+last} · 本组全部 ${fmt(n)} 条评论`
    : '本组暂无评论';
  const counts = [1,2,3,4,5].map(star => state.rows.filter(row=>Number(row.rating)===star).length);
  const proportion = $('rating-mode').value === 'share';
  const max = proportion ? n || 1 : Math.max(1,...counts);
  const share = count => n ? (100*count/n).toFixed(1)+'%' : '0.0%';
  $('rating-summary').innerHTML = n ? `<strong>${share(counts[3]+counts[4])}</strong><span>的评论给出 4–5 星<br>1–2 星占 ${share(counts[0]+counts[1])}</span>` : '<span>当前没有评论</span>';
  $('rating-hist').innerHTML = counts.map((count,index)=>`<div class="hist-row"><span class="stars">${index+1} 星</span><span class="hist-track"><i style="width:${100*count/max}%"></i></span><span class="hist-num">${proportion ? share(count) : fmt(count)+' 条'}</span></div>`).join('');
}
for (const id of ['ranking-metric','ranking-limit']) $(id).addEventListener('change', drawRanking);
$('rating-mode').addEventListener('change', drawRating);
function drawCities(){let rs=state.rows,g=group(rs,'city').filter(x=>x.count>=Math.max(5,Math.ceil(rs.length*.005))).sort((a,b)=>b.avg-a.avg||b.count-a.count).slice(0,6);$('city-ranking').innerHTML=g.length?g.map(x=>`<button class="city-row ${state.filters.city===x.name?'active':''}" data-city="${esc(x.name)}" title="筛选${esc(x.name)}"><span class="city-name">${esc(x.name)}</span><span class="city-track"><i style="width:${(x.avg/5*100).toFixed(2)}%"></i></span><span class="city-end"><strong>${x.avg.toFixed(2)} ★</strong><small>${fmt(x.count)} 条</small></span></button>`).join(''):'<p class="card-description">暂无可比较的城市。</p>';
 $('city-ranking').querySelectorAll('[data-city]').forEach(el=>el.addEventListener('click',()=>updateFilters({city:state.filters.city===el.dataset.city?'全部城市':el.dataset.city})));}
function drawRestaurants() {
  const stores = group(state.rows, rowKeyForRestaurant)
    .filter(store => store.items[0].restaurant && store.count >= Math.max(4,Math.ceil(state.rows.length*.003)))
    .sort((a,b)=>b.avg-a.avg||b.count-a.count).slice(0,4);
  const list = $('restaurant-list');
  list.innerHTML = stores.map((store,index)=>{
    const first=store.items[0];
    return `<details class="store-reviews"><summary class="restaurant-row">
      <span class="restaurant-num">${String(index+1).padStart(2,'0')}</span>
      <span class="restaurant-text"><strong>${esc(first.restaurant)}</strong><span>${esc(first.city)} · ${esc(first.cuisine)}</span></span>
      <span class="restaurant-rating"><strong>${store.avg.toFixed(2)} ★</strong><small>${fmt(store.count)} 条评论 ▾</small></span>
    </summary><div class="review-list"></div></details>`;
  }).join('') || '<p class="card-description">当前范围内没有评论量足够的餐厅。</p>';
  list.querySelectorAll('.store-reviews').forEach((details,index)=>{
    details.addEventListener('toggle',()=>{
      if (details.open && !details.querySelector('.review-list').children.length)
        displayStoreReviews(details.querySelector('.review-list'), stores[index].items.slice().reverse());
    });
  });
}

function rowKeyForRestaurant(row) {
  return row.business_id || JSON.stringify([row.restaurant,row.city,row.state,row.cuisine]);
}

function displayStoreReviews(list,reviews) {
  let offset=0;
  const more=document.createElement('button');
  more.type='button';
  more.className='translate-review';
  function showBatch() {
    for(const review of reviews.slice(offset,offset+5)) {
      const item=document.createElement('details');
      item.className='store-review';
      item.innerHTML=`<summary><strong>${Number(review.rating).toFixed(1)} ★</strong> · ${esc(review.date)} <span>${esc(review.text.slice(0,92))}${review.text.length>92?'…':''}</span></summary>
      <p class="review-original" lang="en">${esc(review.text)}</p>
      <button type="button" class="translate-review">翻译成中文</button><p class="review-translation" lang="zh-CN" aria-live="polite"></p>`;
      const button=item.querySelector('button');
      button.addEventListener('click',()=>translateStoreReview(review.text,button,item.querySelector('.review-translation')));
      list.insertBefore(item,more);
    }
    offset+=5;
    more.hidden=offset>=reviews.length;
    more.textContent=`再显示 ${Math.min(5,reviews.length-offset)} 条评论`;
  }
  more.addEventListener('click',showBatch);
  list.append(more);
  showBatch();
}

let reviewTranslator;
async function translateStoreReview(original,button,output) {
  if (!globalThis.Translator) {
    output.textContent='当前浏览器未提供本地翻译。可在支持内置翻译的桌面 Chrome 中打开本页。';
    return;
  }
  button.disabled=true;
  output.textContent='正在准备本地翻译…';
  try {
    reviewTranslator ??= Translator.create({
      sourceLanguage:'en',targetLanguage:'zh',
      monitor(monitor) {
        monitor.addEventListener('downloadprogress', event=>{
          output.textContent=`正在下载翻译语言包 · ${Math.round(event.loaded*100)}%`;
        });
      }
    }).catch(error=>{reviewTranslator=undefined;throw error;});
    const translator=await reviewTranslator;
    output.textContent='机器译文 · '+await translator.translate(original);
    button.hidden=true;
  } catch {
    output.textContent='本地翻译暂时不可用。可稍后重试。';
  } finally {
    button.disabled=false;
  }
}

const TOPICS=[['味道','food|tasty|flavor|delicious|taste|bland|fresh|meal|味道|口味|好吃'],['服务','service|staff|waiter|friendly|rude|server|服务|态度'],['价格','price|value|expensive|worth|cheap|贵|价格'],['环境','atmosphere|ambience|cozy|decor|place|environment|环境|气氛'],['排队','wait|waiting|line|crowded|排队|等位'],['分量','portion|size|generous|分量'],['食材','cold|fresh|quality|dish|食材|新鲜']];
function drawTopics(){let rs=state.rows;let stats=TOPICS.map(([name,keys])=>{let re=new RegExp('\\b('+keys.split('|').filter(x=>/^[a-z]+$/.test(x)).join('|')+')\\b|'+keys.split('|').filter(x=>!/^[a-z]+$/.test(x)).join('|'),'i');return{name,n:rs.filter(r=>re.test(r.text)).length}}).sort((a,b)=>b.n-a.n);$('topics').innerHTML=stats.map(v=>`<button class="topic-chip" data-topic="${esc(v.name)}">${esc(v.name)} <span>${fmt(v.n)}</span></button>`).join('');$('topics').querySelectorAll('button').forEach(b=>b.addEventListener('click',()=>ask(`请检索历史评论，分析${b.dataset.topic}方面的好评和差评，并引用原文。`)));}
function addChat(type,text,mode){let welcome=$('chat-thread').querySelector('.welcome');if(welcome)welcome.remove();let div=document.createElement('div');div.className='message '+type;if(type==='user')div.textContent=text;else div.innerHTML=`<div class="msg-head">${mode==='model'?'✳ AI 结合评论证据回答':'⌕ 本地数据分析 + 评论检索'}</div><div>${esc(text)}</div>`;$('chat-thread').append(div);$('chat-thread').scrollTop=$('chat-thread').scrollHeight;return div}
let recommendationContext = null;
function recommendationCard(item, filters, rows) {
  const card = document.createElement('div');
  card.className = 'guide-pick';
  card.innerHTML = `<div class="restaurant-row"><div class="restaurant-text"><strong>${esc(item.name)}</strong>
    <span>${esc(item.city)} · ${esc(item.cuisine)}</span></div><div class="restaurant-rating">
    <strong>${item.business_stars.toFixed(1)} ★</strong><small>${fmt(item.review_count)} 条商家总评论</small></div></div>
    <div class="pick-actions"><details><summary>读这家店的样本评论（${fmt(rows.length)}）</summary><div class="review-list"></div></details>
    <button type="button">探索所在城市 ↗</button></div>`;
  const details = card.querySelector('details');
  details.addEventListener('toggle', () => {
    if (details.open && !details.querySelector('.review-list').children.length)
      displayStoreReviews(details.querySelector('.review-list'), [...rows].reverse());
  });
  card.querySelector('.pick-actions > button').onclick = () => {
    updateFilters({...filters, city:item.city, cuisine:item.cuisine});
    $('atlas-title').focus({preventScroll:true});
    $('city-guide').scrollIntoView({block:'center'});
  };
  return card;
}

async function ask(question) {
  question = String(question||'').trim();
  if (!question || state.busy) return;
  const pageFilters = {...state.filters};
  state.busy = true;
  cityGuide.syncAsk();
  $('send-btn').disabled = true;
  addChat('user',question);
  const loading = addChat('bot','正在整理当前统计结果，并查找对应的原始评论…','local');
  try {
    const response = await fetch('/api/chat', {method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({question,filters:pageFilters,context:recommendationContext})});
    const d = await response.json();
    if (!response.ok) throw Error(d.error || '问答接口错误');
    recommendationContext = d.recommendations ? {filters:d.filters,page_filters:pageFilters,
      minimum:d.minimum,ids:d.recommendations.map(row=>row.business_id)} : null;
    loading.remove();
    const reply = addChat('bot',d.answer,d.mode);
    if (d.recommendations?.length) {
      const scopedRows = getRows(d.filters);
      for (const item of d.recommendations) {
        reply.append(recommendationCard(item,d.filters,scopedRows.filter(row=>row.business_id===item.business_id)));
      }
    }
    if (d.analysis) renderAnswerChart(reply,d.analysis);
    showEvidence(d.evidence||[],d.data_mode);
    if (d.warning) flash(d.warning);
    return {reply, data:d};
  } catch (error) {
    loading.remove();
    const reply = addChat('bot','暂时无法完成回答：'+error.message+'。请确认服务正在运行。','local');
    return {reply, error:true};
  } finally {
    state.busy = false;
    $('send-btn').disabled = false;
    cityGuide.syncAsk();
  }
}
function showEvidence(items,mode){$('evidence-count').textContent=items.length+' 条证据';$('evidence-box').querySelectorAll('.evidence-item,.evidence-empty').forEach(e=>e.remove());let anchor=$('evidence-box').querySelector('.proof-note');if(!items.length){anchor.insertAdjacentHTML('beforebegin','<div class="evidence-empty">当前没有找到可引用的原始评论。</div>');return}items.forEach(x=>{let el=document.createElement('div');el.className='evidence-item';el.innerHTML=`<div class="evidence-num">[${esc(x.id)}] ${esc(x.restaurant||'餐厅评论')}</div><div class="evidence-text">${esc(x.text)}</div><div class="evidence-meta">${esc(x.date)} · ${esc(x.city)} · ${esc(x.cuisine)} · ${Number(x.rating).toFixed(1)} ★ · ${mode==='demo'?'合成演示记录':'原始 CSV 第 '+esc(x.source_row)+' 行'}</div>`;el.addEventListener('click',()=>el.classList.toggle('expanded'));anchor.before(el)});}
function fillSelect(id,items,all){$(id).innerHTML=`<option>${esc(all)}</option>`+items.map(x=>`<option>${esc(x)}</option>`).join('')}
function explainSource(){if(!state.data)return;let m=state.data.meta;$('info-content').innerHTML=`<div class="modal-body"><p><b>当前使用：</b>${esc(m.title)}</p><p><b>数据来源：</b>${esc(m.source)}</p>${m.source_url?`<p><a href="${esc(m.source_url)}" target="_blank" rel="noopener">查看公开数据出处 ↗</a></p>`:''}<p><b>评论均分：</b>样本里每条评论的星级取算术平均，不等于实时餐厅评分。评论数量不能被视为真实客流或销量。</p><p><b>趋势：</b>按每条评论日期计算月均分和评论条数。时间段里有时样本较少，趋势仅供观察。</p><p><b>可信问答：</b>先做本地统计，再按当前城市、菜系、年份检索原始评论。配置模型后，模型根据这些内容作答；原文证据包含日期与来源编号。RAG 可以降低幻觉风险，但不能直接证明因果关系。</p><p><b>特别提醒：</b>${esc(m.note||'无')}</p><p><b>API Key：</b>仅在本地 <code>config.local.json</code> 填写；由 Python 服务读取，浏览器不会接收密钥。</p></div>`;$('info-dialog').showModal()}
async function init(){try{let res=await fetch('/api/data');if(!res.ok)throw Error('本地数据服务尚未启动');state.data=await res.json();state.all=(state.data.reviews||[]).slice().sort((a,b)=>a.date.localeCompare(b.date));let m=state.data.meta;
 $('mode-badge').classList.toggle('demo',m.mode==='demo');$('mode-badge').textContent=m.mode==='demo'?'合成数据 · 仅供预览':'真实历史数据';$('report-date').textContent=state.all.length?`${state.all[0].date.slice(0,7)} — ${state.all.at(-1).date.slice(0,7)}`:'暂无日期';
 $('data-state').textContent=m.mode==='demo'?'SYNTHETIC DEMO / 非真实餐厅统计':'HISTORICAL REVIEWS / 真实历史评论';$('data-note').textContent=m.mode==='demo'?'当前为生成的演示记录，导入公开真实样本后会自动切换':(m.source||'历史餐饮评论数据');
 fillSelect('city-select',[...new Set(state.all.map(r=>r.city))].sort(),'全部城市');fillSelect('cuisine-select',[...new Set(state.all.map(r=>r.cuisine))].sort(),'全部菜系');fillSelect('year-select',[...new Set(state.all.map(r=>r.date.slice(0,4)))].sort().reverse(),'全部年份');
 try{let status=await(await fetch('/api/status')).json();$('ai-mode').textContent=status.connected?'AI + RAG':'本地评论检索';$('ai-subtitle').textContent=status.connected?'AI 将结合统计结果与原始评论证据作答':'尚未填写 API Key：先用统计与评论检索体验功能'}catch{}
 update();}catch(e){$('mode-badge').textContent='连接失败';$('trend-chart').innerHTML='<p class="card-description" style="padding:70px 0">'+esc(e.message)+'。请先运行 start.bat，而不是双击 HTML 文件。</p>';flash(e.message)}}
for(let k of ['city','cuisine','year'])$(k+'-select').addEventListener('change',e=>updateFilters({[k]:e.target.value}));
$('reset-btn').addEventListener('click',()=>updateFilters({city:'全部城市',cuisine:'全部菜系',year:'全部年份'}));
document.querySelectorAll('[data-range]').forEach(b=>b.addEventListener('click',()=>{state.range=b.dataset.range;document.querySelectorAll('[data-range]').forEach(x=>x.classList.toggle('active',x===b));drawTrend()}));
document.querySelectorAll('[data-question]').forEach(b=>b.addEventListener('click',()=>ask(b.dataset.question)));
$('chat-form').addEventListener('submit',e=>{e.preventDefault();const input=$('chat-input');if (!state.busy && input.value.trim()) {ask(input.value);input.value=''}});
$('info-btn').addEventListener('click',explainSource);$('footer-info-btn').addEventListener('click',explainSource);$('close-dialog').addEventListener('click',()=>$('info-dialog').close());
cityGuide.start();
init();
setInterval(async()=>{if(!state.data||state.data.meta.mode!=='demo')return;try{let s=await(await fetch('/api/status')).json();if(s.mode==='real')location.reload()}catch{}},10000);

let matrixRequest = 0;
let matrixData;
async function loadMatrix() {
  const request = ++matrixRequest;
  matrixData = null;
  $('deep-note').textContent = '正在计算当前筛选…';
  $('deep-chart').replaceChildren();
  $('matrix').textContent = '';
  $('matrix-summary').textContent = '正在加载当前筛选的数据…';
  try {
    const response = await fetch('/api/analysis?' + new URLSearchParams(state.filters));
    if (!response.ok) throw Error('统计接口不可用');
    const data = await response.json();
    if (request !== matrixRequest) return;
    matrixData = data;
    drawDeepChart();
    drawMatrix();
  } catch {
    if (request === matrixRequest) {
      $('matrix-summary').textContent = '暂时无法载入城市 × 菜系统计。';
      $('deep-note').textContent = '暂时无法载入探索图表。';
    }
  }
}

function drawMatrix() {
  if (!matrixData) return;
  const {matrix, rating_statistics: rating, pearson, correlation_sample: n} = matrixData;
  const metric = $('matrix-metric').value;
  const cityKey = cell => JSON.stringify([cell.city, cell.state]);
  const rank = key => {
    const totals = new Map();
    for (const cell of matrix) {
      const label = key(cell);
      totals.set(label, (totals.get(label) || 0) + cell.count);
    }
    return [...totals].sort((a,b) => b[1]-a[1]).slice(0,8).map(([label]) => label);
  };
  const cities = rank(cityKey), cuisines = rank(cell => cell.cuisine);
  $('matrix-summary').textContent = matrix.length
    ? `按评论量显示前 8 个城市和菜系。灰色为无观测。${pearson === null ? '' : ` 当前餐厅评分与总评论量 Pearson r = ${pearson.toFixed(3)}（n = ${n}）。`}`
    : '当前条件没有观测记录。';
  if (!matrix.length) { $('matrix').replaceChildren(); return; }
  const cells = new Map(matrix.map(cell => [JSON.stringify([cell.city,cell.state,cell.cuisine]), cell]));
  const isCount = metric === 'count' || metric === 'restaurants';
  const max = Math.max(1, ...matrix.map(cell => cell[metric] || 0));
  const table = document.createElement('table');
  table.style.cssText = 'border-spacing:4px;text-align:center;width:100%';
  table.innerHTML = '<thead><tr><th scope="col">城市</th>' + cuisines.map(name => `<th scope="col">${esc(name)}</th>`).join('') + '</tr></thead>';
  const body = table.createTBody();
  for (const key of cities) {
    const [city, region] = JSON.parse(key);
    const tr = body.insertRow();
    tr.insertAdjacentHTML('beforeend',`<th scope="row">${esc(city)} ${esc(region)}</th>`);
    for (const cuisine of cuisines) {
      const td = tr.insertCell();
      const cell = cells.get(JSON.stringify([city,region,cuisine]));
      if (!cell) { td.textContent = '—'; td.style.background = '#39424b'; continue; }
      const delta = cell.mean-rating.mean;
      const value = metric === 'delta' ? delta : cell[metric];
      const intensity = isCount ? value/max : metric === 'mean' ? (value-1)/4 : Math.abs(value)/4;
      const button = document.createElement('button');
      button.textContent = isCount ? fmt(value) : (metric === 'delta' && value > 0 ? '+' : '') + value.toFixed(2);
      button.title = `${city} ${region} · ${cuisine} · ${cell.restaurants} 家样本餐厅 · ${cell.count} 条评论，均分 ${cell.mean.toFixed(2)}`;
      const hue = metric === 'delta' && delta < 0 ? 22 : 191;
      button.style.cssText = `width:100%;padding:8px;border:0;border-radius:5px;color:white;background:hsl(${hue} 60% ${16+23*intensity}%);cursor:pointer`;
      button.addEventListener('click', () => updateFilters({city,cuisine}));
      td.append(button);
    }
  }
  $('matrix').replaceChildren(table);
}
$('matrix-metric').addEventListener('change', drawMatrix);

let playback;
function updateTrendPeers() {
  const dimension = $('trend-dimension').value;
  const select = $('trend-peer');
  const previous = select.value;
  const names = [...new Set(state.all.map(row=>row[dimension]))].sort((a,b)=>a.localeCompare(b));
  select.replaceChildren(new Option('添加对照',''), ...names.filter(name=>name!==state.filters[dimension]).map(name=>new Option(name,name)));
  if ([...select.options].some(option=>option.value===previous)) select.value = previous;
}
$('trend-dimension').addEventListener('change', () => {
  $('trend-peer').value='';
  updateTrendPeers();
  drawTrend();
});
$('trend-peer').addEventListener('change', drawTrend);
function syncTimeline() {
  stopPlayback();
  updateTrendPeers();
  const slider = $('trend-time');
  slider.max = Math.max(1, monthlyData().length);
  slider.value = slider.max;
  slider.disabled = $('trend-play').disabled = Number(slider.max) < 2;
  renderTimeline();
}
function stopPlayback() {
  clearInterval(playback);
  playback = undefined;
  $('trend-play').textContent = '播放';
}
function renderTimeline() {
  const months = monthlyData();
  const end = Number($('trend-time').value);
  const shown = months.slice(0, end);
  const count = shown.reduce((total, month) => total + month.n, 0);
  const sum = shown.reduce((total, month) => total + month.rating*month.n, 0);
  const cutoff = shown.at(-1)?.month;
  $('trend-month').textContent = cutoff || '—';
  $('timeline-impact').textContent = count ? `播放至 ${cutoff} · 本组累计 ${fmt(count)} 条评论 · 均分 ${(sum/count).toFixed(2)} 星` : '当前范围没有月度样本。';
  drawTrend();
}
$('trend-time').addEventListener('input', renderTimeline);
$('trend-play').addEventListener('click', () => {
  if (playback) return stopPlayback();
  const slider = $('trend-time');
  if (slider.value === slider.max) slider.value = '1';
  renderTimeline();
  $('trend-play').textContent = '暂停';
  playback = setInterval(() => {
    slider.value = Number(slider.value) + 1;
    renderTimeline();
    if (slider.value === slider.max) stopPlayback();
  }, 350);
});
$('deep-chart-type').addEventListener('change', drawDeepChart);
for (const id of ['scatter-log','scatter-outliers','scatter-zoom']) {
  $(id).addEventListener('change', drawDeepChart);
}
function drawDeepChart() {
  const type = $('deep-chart-type').value;
  $('scatter-options').hidden = type !== 'scatter';
  if (!matrixData) return;
  const note = $('deep-note');
  const chart = $('deep-chart');
  renderDeepChart(chart, note, type, matrixData);
  const scope = ['city','cuisine','year'].map(key=>state.filters[key]).join(' · ');
  note.textContent = scope + ' ｜ ' + note.textContent;
}
function renderDeepChart(chart, note, type, data) {
  const y = score => 245 - (score - 1) * 51;
  let rightEdge = 870;
  let guide = '';
  let takeaway = '';
  const number = value => Number(value.toFixed(2));
  const grid = () => [1,2,3,4,5].map(score => `<path class="gridline" d="M50 ${y(score)}H${rightEdge}"/><text x="32" y="${y(score)+5}" text-anchor="middle">${score}</text>`).join('');
  let marks;
  if (type === 'scatter') {
    const points = data.points;
    const settings = chart.id === 'deep-chart';
    const log = !settings || $('scatter-log').checked;
    const scale = log ? Math.log1p : Number;
    const max = Math.max(1, ...points.map(row => scale(row.review_count)));
    const visibleMax = max * (settings ? Number($('scatter-zoom').value) : 1);
    const counts = points.map(row => row.review_count).sort((a,b)=>a-b);
    const quartile = fraction => {
      const position = (counts.length - 1) * fraction;
      const lower = Math.floor(position);
      return counts[lower] + (position-lower)*(counts[Math.ceil(position)]-counts[lower]);
    };
    const upperFence = quartile(.75) + 1.5*(quartile(.75)-quartile(.25));
    const colors = ['#37745a','#a64737','#355f9f','#8051a0','#a36a14','#2d7280','#865039','#65703a','#912d65','#5e605a','#2f6167'];
    const cuisines = [...new Set(points.map(row=>row.cuisine))].sort();
    const color = cuisine => colors[cuisines.indexOf(cuisine)%colors.length];
    const visible = points.filter(row=>scale(row.review_count)<=visibleMax);
    marks = visible.map(row => {
      const outlier = settings && $('scatter-outliers').checked && row.review_count > upperFence;
      const detail = `${row.name} · ${row.city} · ${row.cuisine} · ${row.business_stars} 星 · ${row.review_count} 条总评论`;
      return `<circle tabindex="0" data-restaurant="${esc(detail)}" cx="${55+805*scale(row.review_count)/visibleMax}" cy="${y(row.business_stars)}" r="${outlier?5:4}" fill="${color(row.cuisine)}" stroke="${outlier?'#2c3127':'none'}" opacity="${outlier?.82:.52}"><title>${esc(detail)}</title></circle>`;
    }).join('');
    marks += Array.from({length:5}, (_,i)=>{
      const t = visibleMax*i/4;
      return `<text x="${55+805*i/4}" y="264" text-anchor="middle">${fmt(Math.round(log?Math.expm1(t):t))}</text>`;
    }).join('');
    marks += `<text x="455" y="289" text-anchor="middle">历史总评论数（${log?'对数':'线性'}坐标）</text>`;
    note.textContent = points.length ? `显示 ${visible.length} / ${points.length} 家 · 当前筛选整体 Pearson r = ${data.pearson?.toFixed(3) ?? '不可计算'}` : '当前范围没有可用的餐厅评分与评论数。';
    const r = data.pearson;
    const direction = r == null ? '样本不足，暂无法判断线性关联。' :
      Math.abs(r) < .1 ? '两项指标的线性关联很小。' :
      `${Math.abs(r)<.3?'较弱':Math.abs(r)<.6?'中等':'较强'}${r>0?'正':'负'}相关。评论多寡不能解释评分高低。`;
    const flagged = visible.filter(row=>row.review_count>upperFence).length;
    takeaway = points.length ? direction + (settings && $('scatter-outliers').checked
      ? ` 当前视图有 ${flagged} 家超过评论量上界（${fmt(Math.floor(upperFence))} 条）。` : '') : '';
    guide = '<text class="plot-guide" x="50" y="22">商家历史评分（星） · 每个点代表一家餐厅</text>';
    chart.dataset.legend = cuisines.map(cuisine=>`<span><i style="background:${color(cuisine)}"></i>${esc(cuisine)}</span>`).join('');
  } else {
    const groups = data.distributions.filter(group => type === 'box' || group.density.length).slice(0, 8);
    note.textContent = groups.length ? (type === 'box' ? '评论星级 · 1.5 × IQR 须线 · 圆点为异常评分' : '评论星级 · 高斯核密度 · 每组至少 10 条且评分存在差异') : '当前范围的样本不足。';
    if (!groups.length) {
      chart.replaceChildren();
      return;
    }
    const single = groups.length === 1;
    if (single) rightEdge = 470;
    const highest = Math.max(...groups.map(group=>group.stats.median));
    const leaders = groups.filter(group=>group.stats.median===highest).map(group=>group.name);
    const sample = groups[0];
    takeaway = single
      ? `${sample.name}共有 ${fmt(sample.n)} 条评论，中位数为 ${number(sample.stats.median)} 星，中间约一半的评分落在 ${number(sample.stats.q1)}–${number(sample.stats.q3)} 星。`
      : `在展示的 ${groups.length} 个菜系里，${leaders.join('、')}的中位数最高（${number(highest)} 星）。箱体（或分位区间）越短，中间一半评分越集中。`;
    if (type === 'violin' && single) {
      const peak = sample.density.reduce((best,point)=>point[1]>best[1]?point:best);
      takeaway += ` 密度曲线最宽处在约 ${number(peak[0])} 星。`;
    }
    guide = `<text class="plot-guide" x="50" y="22">评论星级 · ${type==='box'?'箱内横线是中位数，箱体包含中间约一半评分':'同一菜系中，越宽表示该星级附近的评分越集中'}</text>`;
    marks = groups.map((group,index) => {
      const x = single ? 245 : 52 + 810*(index+.5)/groups.length;
      const {q1,q3,median,lower,upper,outliers} = group.stats;
      const shape = type === 'box' ?
        `<path d="M${x} ${y(lower)}V${y(upper)} M${x-10} ${y(lower)}h20 M${x-10} ${y(upper)}h20" stroke="#527857"/><rect x="${x-18}" y="${y(q3)}" width="36" height="${Math.max(1,y(q1)-y(q3))}" fill="#bbcfb6" stroke="#527857"/><path d="M${x-18} ${y(median)}h36" stroke="#263f31" stroke-width="2"/>${[...new Set(outliers)].map(value=>`<circle cx="${x}" cy="${y(value)}" r="3" fill="#a44f30"/>`).join('')}` :
        `<polygon fill="#bbcfb6" stroke="#527857" points="${[...group.density.map(([v,d])=>[x-d*25,y(v)]),...group.density.slice().reverse().map(([v,d])=>[x+d*25,y(v)])].join(' ')}"/>`;
      if (single) {
        const peak = group.density.length ? group.density.reduce((best,point)=>point[1]>best[1]?point:best) : null;
        const details = type === 'box' ? [
          '箱内横线 · 中位数 '+number(median)+' 星',
          '箱体 · 中间约一半为 '+number(q1)+'–'+number(q3)+' 星',
          '须线 · 延伸至 '+number(lower)+'–'+number(upper)+' 星',
          '异常评分 · '+fmt(outliers.length)+' 条'
        ] : ['最宽处 · 约 '+number(peak[0])+' 星', '中位数 · '+number(median)+' 星',
          '中间约一半 · '+number(q1)+'–'+number(q3)+' 星', '宽度表示集中程度'];
        guide += '<rect x="490" y="64" width="360" height="157" rx="9" fill="#edf0e3"/>' +
          details.map((detail,i)=>`<text class="plot-guide" x="510" y="${96+i*34}">${esc(detail)}</text>`).join('');
      }
      return `<g><title>${esc(group.name)} · n=${group.n} · Q1=${q1} · 中位数=${median} · Q3=${q3}</title>${shape}<text x="${x}" y="268" text-anchor="middle">${esc(group.name)}</text><text x="${x}" y="286" text-anchor="middle">n=${group.n}</text></g>`;
    }).join('');
  }
  chart.innerHTML = `<svg viewBox="0 0 900 300" role="img" aria-label="${({box:'箱线图',violin:'小提琴图',scatter:'散点图'})[type]}">${grid()}${marks}${guide}</svg>${takeaway ? `<p class="chart-takeaway"><strong>读图结论</strong> ${esc(takeaway)}</p>` : ''}<p class="chart-detail" aria-live="polite"></p>`;
  if (type === 'scatter') chart.insertAdjacentHTML('beforeend', `<div class="scatter-legend">${chart.dataset.legend}</div>`);
  chart.querySelectorAll('[data-restaurant]').forEach(point => {
    const reveal = () => { chart.querySelector('.chart-detail').textContent = point.dataset.restaurant; };
    point.addEventListener('click', reveal);
    point.addEventListener('focus', reveal);
  });
}

function renderAnswerChart(reply, analysis) {
  const note = document.createElement('p');
  const chart = document.createElement('div');
  chart.className = 'answer-chart';
  reply.append(note, chart);
  if (['box','violin','scatter'].includes(analysis.chart)) {
    renderDeepChart(chart, note, analysis.chart, analysis);
    return;
  }
  if (analysis.chart === 'line') {
    const months = analysis.months;
    if (!months.length) { note.textContent = '当前没有月度记录。'; return; }
    const path = months.map((month, index) => [24 + index*352/Math.max(1,months.length-1),100-(month.mean-1)*20]);
    chart.innerHTML = `<svg viewBox="0 0 400 115" role="img" aria-label="月度评论均分折线图"><polyline points="${path.join(' ')}" fill="none" stroke="#527857" stroke-width="2"/>${path.map(([x,y],index)=>`<circle cx="${x}" cy="${y}" r="3" fill="#527857"><title>${esc(months[index].month)} · ${months[index].mean.toFixed(2)} 星</title></circle>`).join('')}</svg>`;
    note.textContent = months[0].month + ' 至 ' + months.at(-1).month + ' · 月度评论均分（1–5 星）';
    return;
  }
  if (analysis.chart === 'heatmap') {
    const cities = [...new Set(analysis.values.map(row=>row.city))];
    const cuisines = [...new Set(analysis.values.map(row=>row.name))];
    const cells = new Map(analysis.values.map(row=>[JSON.stringify([row.city,row.name]),row.count]));
    const max = Math.max(1,...cells.values());
    chart.innerHTML = '<table><thead><tr><th>城市</th>'+cuisines.map(name=>`<th>${esc(name)}</th>`).join('')+'</tr></thead><tbody>'+cities.map(city=>`<tr><th>${esc(city)}</th>${cuisines.map(name=>{const count=cells.get(JSON.stringify([city,name]));return count ? `<td style="background:hsl(136 22% ${95-35*count/max}%)">${count}</td>` : '<td>—</td>';}).join('')}</tr>`).join('')+'</tbody></table>';
    return;
  }
  const ranking = analysis.chart === 'ranking';
  const values = ranking ? analysis.values.map(row=>[row.name,row.mean]) : Object.entries(analysis.values);
  const max = ranking ? 5 : Math.max(1,...values.map(([,value])=>value));
  chart.innerHTML = values.map(([name,value])=>`<div class="hist-row"><span>${esc(name)}${ranking?'':' 星'}</span><span class="hist-track"><i style="width:${100*value/max}%"></i></span><span class="hist-num">${ranking?value.toFixed(2):fmt(value)}</span></div>`).join('');
}
