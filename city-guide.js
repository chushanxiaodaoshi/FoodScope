// City points and state outlines share a continental US Albers projection.
const cityGuide = (() => {
  const el = id => document.getElementById(id);
  const canvas = el('atlas-canvas');
  const land = el('atlas-land').firstElementChild;
  const pins = el('atlas-pins');
  const demoStates = {'费城':'PA','图森':'AZ','新奥尔良':'LA','纳什维尔':'TN','坦帕':'FL'};
  const national = {x:354, y:183, w:565, h:358};
  let atlas, failed = false, camera, frame, width, height;
  let locations = [], matches = [], selectedCity = '', currentScope = '', requestId = 0;

  function start() {
    fetch('/city-atlas.json').then(response => {
      if (!response.ok) throw new Error('atlas');
      return response.json();
    }).then(data => {
      atlas = data;
      for (const [region,outline] of Object.entries(data.states)) {
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.dataset.region = region;
        path.setAttribute('d', outline);
        land.append(path);
      }
      if (state.data) update();
    }).catch(() => { failed = true; draw(); });
    new ResizeObserver(draw).observe(canvas);
  }

  function selectCity(city) {
    updateFilters({city});
    el('atlas-title').focus({preventScroll:true});
  }

  function update() {
    const {city, cuisine, year} = state.filters;
    const scope = JSON.stringify([city,cuisine,year]);
    if (scope !== currentScope) {
      currentScope = scope;
      requestId++;
      el('atlas-answer').hidden = true;
      el('atlas-picks').replaceChildren();
      el('atlas-full').onclick = null;
    }
    selectedCity = city === '全部城市' ? '' : city;
    const pool = selectedCity ? getRows({...state.filters, city:'全部城市'}) : state.rows;
    const groups = new Map();
    const demo = state.data.meta.mode === 'demo';
    for (const row of pool) {
      const region = row.state || (demo ? demoStates[row.city] : '');
      const key = region + '|' + row.city;
      if (!groups.has(key)) groups.set(key, {city:row.city, region, point:atlas?.places[key], count:0});
      groups.get(key).count++;
    }
    locations = [...groups.values()].sort((a,b) => b.count - a.count);
    matches = locations.filter(p => p.point && (!selectedCity || p.city === selectedCity));
    const regions = new Set(matches.map(p => p.region));
    for (const path of land.children) path.classList.toggle('selected-region', Boolean(selectedCity && regions.has(path.dataset.region)));
    el('atlas-view').textContent = selectedCity ? [selectedCity,...regions].join(' · ') : '美国本土';
    el('atlas-key').textContent = selectedCity && matches.length ? '橙色点为所选城市 · 定位精度到城市' : '城市代表点 · 标注部分样本城市';
    const active = [selectedCity, cuisine === '全部菜系' ? '' : cuisine, year === '全部年份' ? '' : year + ' 年'].filter(Boolean);
    el('atlas-title').textContent = selectedCity ? '在' + selectedCity + '吃什么？' : '从哪座城市开吃？';
    el('atlas-context').textContent = (active.join(' · ') || (demo ? '美国城市演示样本' : '美国餐饮历史样本')) +
      '，共有 ' + fmt(state.rows.length) + ' 条' + (demo ? '模拟评论。' : '评论。');
    el('atlas-back').hidden = !selectedCity;
    const options = selectedCity
      ? group(getRows({...state.filters, cuisine:'全部菜系'}), 'cuisine').sort((a,b) => b.count-a.count).map(p => p.name)
      : [...new Set(locations.map(p => p.city))];
    el('atlas-prompt').textContent = options.length ? (selectedCity ? '尝尝当地菜系' : '从热门城市出发') : '';
    const shortcuts = el('atlas-shortcuts');
    const hadFocus = shortcuts.contains(document.activeElement);
    shortcuts.replaceChildren();
    const visible = options.slice(0,3);
    if (selectedCity && cuisine!=='全部菜系' && !visible.includes(cuisine)) visible.push(cuisine);
    for (const name of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      if (selectedCity) {
        button.insertAdjacentHTML('afterbegin',platePhoto(name));
        button.setAttribute('aria-pressed',String(name===cuisine));
        button.onclick = () => updateFilters({cuisine:name===cuisine ? '全部菜系' : name});
      } else button.onclick = () => selectCity(name);
      shortcuts.append(button);
    }
    if (hadFocus) el('atlas-title').focus({preventScroll:true});
    syncAsk();
    draw();
  }

  function syncAsk() {
    const button = el('atlas-ask');
    button.disabled = state.busy || !state.rows.length;
    button.textContent = state.busy ? '助手正在回答…' :
      state.data?.meta.mode === 'demo' ? '请助手解读评论 ↗' : '请助手推荐餐厅 ↗';
  }

  function draw() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    cancelAnimationFrame(frame);
    const empty = el('atlas-empty');
    empty.hidden = matches.length > 0 && !failed;
    empty.textContent = failed ? '地图暂未载入，可用城市筛选继续探索。' :
      !atlas || !state.data ? '正在展开地图…' : !state.rows.length ? '当前筛选没有评论，换个菜系或年份试试。' :
      '当前样本缺少可核实的城市坐标，可继续查看餐厅和评论。';
    const activePin = pins.contains(document.activeElement);
    pins.replaceChildren();
    const xs = matches.map(p => p.point[0]), ys = matches.map(p => p.point[1]);
    const view = {...national};
    if (matches.length && (selectedCity || state.filters.cuisine !== '全部菜系' || state.filters.year !== '全部年份')) {
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      Object.assign(view, {x:(left+right)/2, y:(top+bottom)/2,
        w:Math.max(80,(right-left)*1.16), h:Math.max(56,(bottom-top)*1.18)});
    }
    const target = {x:view.x, y:view.y, k:Math.min((width-32)/view.w,(height-26)/view.h)};
    const markers = [];
    const occupied = [];
    const candidates = matches.length ? [...matches, ...(selectedCity ? locations.filter(p => p.point && p.city !== selectedCity) : [])] : [];
    for (const loc of candidates) {
      const x = (loc.point[0]-target.x)*target.k+width/2;
      const y = (loc.point[1]-target.y)*target.k+height/2;
      if (x < 15 || x > width-15 || y < 14 || y > height-14) continue;
      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = 'atlas-pin';
      pin.classList.toggle('is-current', loc.city === selectedCity);
      pin.classList.toggle('is-neighbor', Boolean(selectedCity && loc.city !== selectedCity));
      pin.textContent = loc.city;
      pin.title = loc.city + ' ' + loc.region + ' · ' + fmt(loc.count) + ' 条评论';
      pin.setAttribute('aria-label', '探索' + pin.title);
      pin.onclick = () => selectCity(loc.city);
      pins.append(pin);
      const length = pin.offsetWidth;
      const layouts = [
        {left:x-7, right:x+length-7, flip:false},
        {left:x-length+7, right:x+7, flip:true}
      ];
      const box = layouts.find(b => b.left>=0 && b.right<=width && occupied.every(r =>
        Math.abs(r.y-y)>=23 || b.left>=r.right+3 || b.right<=r.left-3));
      if (!box) { pin.remove(); continue; }
      pin.classList.toggle('on-left', box.flip);
      occupied.push({...box,y});
      markers.push({pin, point:loc.point});
      if (markers.length >= 18) break;
    }
    if (activePin) el('atlas-title').focus({preventScroll:true});
    function paint(c) {
      camera = c;
      const dx=width/2-c.x*c.k, dy=height/2-c.y*c.k;
      land.setAttribute('transform', 'translate('+dx+' '+dy+') scale('+c.k+')');
      for (const {pin,point} of markers) {
        pin.style.left = (point[0]*c.k+dx)+'px';
        pin.style.top = (point[1]*c.k+dy)+'px';
      }
    }
    const from = camera;
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches ||
        (from.x===target.x && from.y===target.y && from.k===target.k)) { paint(target); return; }
    const start = performance.now();
    function move(now) {
      const progress = Math.min(1,(now-start)/320);
      const t = 1-(1-progress)**3;
      paint({x:from.x+(target.x-from.x)*t,y:from.y+(target.y-from.y)*t,k:from.k+(target.k-from.k)*t});
      if (progress<1) frame=requestAnimationFrame(move);
    }
    frame=requestAnimationFrame(move);
  }

  el('atlas-back').onclick = () => selectCity('全部城市');
  function openReply(result, card) {
    const target = card || result.reply;
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  }

  el('atlas-ask').onclick = async () => {
    if (state.busy || !state.rows.length) return;
    const id = ++requestId;
    const scope = Object.values(state.filters).filter(value => !value.startsWith('全部')).join(' · ') || '全部城市';
    const question = state.data.meta.mode === 'demo' ? '这里的评论主要在说什么？请引用原文。' : '请推荐几家值得尝试的餐厅，并给出评论依据。';
    el('atlas-answer').hidden = false;
    const status = el('atlas-answer-status');
    const full = el('atlas-full');
    const picks = el('atlas-picks');
    status.textContent = '正在为' + scope + '整理评论…';
    full.hidden = true;
    picks.replaceChildren();
    const result = await ask(scope+'｜'+question);
    if (id !== requestId || !result) return;
    const restaurants = result.data?.recommendations || [];
    status.textContent = restaurants.length ? scope+' · 助手精选' :
      result.error ? '助手暂时无法回答，请稍后重试。' : result.data.answer;
    full.hidden = false;
    full.onclick = () => openReply(result);
    restaurants.slice(0,3).forEach((item,index) => {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.innerHTML = `<strong>${esc(item.name)}</strong><span>${esc(item.city)} · ${esc(item.cuisine)} · ${item.business_stars.toFixed(1)} ★</span><small>读这家店的评论 ↗</small>`;
      pick.onclick = () => openReply(result,result.openRestaurant(index));
      picks.append(pick);
    });
  };
  return {start, update, syncAsk};
})();
