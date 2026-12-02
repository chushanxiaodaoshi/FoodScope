"""FoodScope local server. API key stays server-side in config.local.json."""
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from collections import Counter,defaultdict
from functools import lru_cache
from semantic_search import semantic_scores
import os,json,re,math,datetime,urllib.request,urllib.error,threading,webbrowser,sys
from analysis_tools import analysis_plan, exploration_data, run_analysis_tool, search_restaurants, summarize
ROOT=Path(__file__).resolve().parent


def read_config():
    path = ROOT / 'config.local.json'
    config = json.loads(path.read_text(encoding='utf8')) if path.is_file() else {}
    for field in ('api_key', 'base_url', 'model'):
        if 'FOODSCOPE_' + field.upper() in os.environ:
            config[field] = os.environ['FOODSCOPE_' + field.upper()]
    return config


def read_data():
 path=ROOT/'data'/'real.json'
 if not path.exists():path=ROOT/'data'/'demo.json'
 data=json.loads(path.read_text(encoding='utf8'))
 if data['meta']['mode']=='real':
  us_states=set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split())
  data['reviews']=[row for row in data['reviews'] if row.get('state') in us_states]
  data['meta']['title']='Yelp 美国餐饮历史样本'
 return data

def tokens(s):
 s=str(s or '').lower()
 eng=re.findall(r'[a-z]{3,}|\d{2,}',s)
 zh=re.findall(r'[\u4e00-\u9fff]{2,}',s)
 grams=[x[i:i+2] for x in zh for i in range(len(x)-1)]
 return eng+grams


DISH_CUISINES = {
 '寿司':'日料', '刺身':'日料', '日式拉面':'日料', '日本料理':'日料', '日式':'日料',
 '汉堡':'美式', '三明治':'美式', '比萨':'披萨', '意面':'意大利菜', '意大利面':'意大利菜',
 '塔可':'墨西哥菜', '墨西哥卷':'墨西哥菜', '咖啡':'咖啡甜点', '甜品':'咖啡甜点',
 '甜点':'咖啡甜点', '可颂':'咖啡甜点', '饺子':'中餐', '点心':'中餐', '烤虾':'海鲜',
 '烤肋排':'烧烤', '牛排':'烧烤', '泰国菜':'亚洲融合', '韩式拌饭':'亚洲融合',
}

def mentioned_label(question, names):
 for label in sorted(names, key=len, reverse=True):
  pattern = re.escape(label)
  if label.isascii():
   pattern = r'(?<![a-z])' + pattern + r'(?![a-z])'
  if re.search(pattern, question, re.I):
   return label
 return None

def restaurant_request(question, cuisine):
 if re.search(r'推荐|找.{0,8}(?:餐厅|日料|中餐)|recommend', question, re.I):
  return True
 if re.search(r'趋势|差评|抱怨|负面|评分分布|热力图|箱线|散点|相关性', question):
  return False
 if re.search(r'想[吃喝]|去(?:哪儿|哪里)吃|吃什么好|找(?:一|两|几)?家', question):
  return True
 return bool(re.search(r'哪里有|哪儿有|哪里吃|哪家|哪几家|有没有', question)
             and (cuisine or re.search(r'餐厅|饭店|好吃的', question)))

KEYWORDS={
 '服务':['service','staff','waiter','waitress','wait','friendly','rude','slow','服务','排队','态度'],
 '口味':['food','taste','fresh','delicious','flavor','meal','tasty','bland','口味','味道','好吃'],
 '性价比':['price','expensive','value','cost','worth','cheap','性价比','价格','贵','便宜'],
 '环境':['space','ambience','ambiance','atmosphere','noise','cozy','crowded','环境','卫生','吵'],
 '差评':['disappointing','bad','worst','slow','cold','disappoint','差评','下降','下滑','负面'],
}

def filtered(reviews,filters):
 city=str(filters.get('city') or '全部城市'); cuisine=str(filters.get('cuisine') or '全部菜系');year=str(filters.get('year') or '全部年份')
 return [r for r in reviews if (city=='全部城市' or r['city']==city) and (cuisine=='全部菜系' or r['cuisine']==cuisine) and (year=='全部年份' or r['date'].startswith(year))]

@lru_cache(maxsize=20000)
def text_vector(text):
 """Normalized sparse term-frequency embedding for local cosine search."""
 counts=Counter(tokens(text))
 weights={term:1+math.log(count) for term,count in counts.items()}
 norm=math.sqrt(sum(weight**2 for weight in weights.values()))
 return {term:weight/norm for term,weight in weights.items()} if norm else {}


def retrieval(reviews,query,filters,limit=5):
 subset=filtered(reviews,filters)
 if len(subset)>18000:subset=subset[-18000:]
 q=str(query).lower()
 concepts=[key for key in KEYWORDS if key in q]
 translated=[term for key in concepts for term in KEYWORDS[key]]
 semantic=semantic_scores(subset,q)
 query_vector=text_vector(q+' '+' '.join(translated))
 relevant=[]
 for r in subset:
  txt=r['text'].lower()
  vector=text_vector(txt)
  cosine=sum(weight*vector.get(term,0) for term,weight in query_vector.items())
  bonus=sum(sum(1 for k in KEYWORDS[key] if k in txt)*.75 for key in concepts)
  if ('差评' in q or '下降' in q or '问题' in q) and r['rating']<=2:bonus+=1.8
  if ('推荐' in q or '最好' in q or '高分' in q) and r['rating']>=4:bonus+=.7
  if ('最近' in q or '趋势' in q) and r['date']>=subset[max(0,len(subset)-min(500,len(subset)))]['date']:bonus+=.2
  score=semantic[r['id']]*8+cosine*.35+min(bonus,2)*.08 if semantic else cosine*4+bonus+(r['rating']<3)*.04
  relevant.append((score,r))
 relevant.sort(key=lambda x:(x[0],x[1]['date']),reverse=True)
 # ensure evidence not only positive by default
 results=[r for _,r in relevant[:limit]]
 return results

def analytics(rows,query):
 if not rows:return '当前筛选范围没有可用评论，无法形成结论。'
 ave=sum(float(r['rating']) for r in rows)/len(rows)
 groups=defaultdict(list)
 for r in rows:groups[r['cuisine']].append(float(r['rating']))
 top=sorted(((k,len(v),sum(v)/len(v)) for k,v in groups.items()),key=lambda x:x[2],reverse=True)
 top=[x for x in top if x[1]>=max(8,len(rows)*.015)] or top
 month=defaultdict(list)
 for r in rows: month[r['date'][:7]].append(float(r['rating']))
 dates=sorted(month)
 recent=dates[-3:];old=dates[-6:-3] if len(dates)>=6 else dates[:3]
 m1=sum(x for d in recent for x in month[d])/sum(len(month[d]) for d in recent) if recent else ave
 m0=sum(x for d in old for x in month[d])/sum(len(month[d]) for d in old) if old else ave
 return (f'筛选内共有 {len(rows):,} 条有文字且可识别日期的历史评论，评论星级平均值 {ave:.2f}/5。'
 f'高分菜系（需要样本数支持）：'+ '、'.join(f'{k} {s:.2f}分（{n}条）' for k,n,s in top[:4])+ '。'
 f'近3个有评论月份的均分 {m1:.2f}，之前3个月 {m0:.2f}，差值 {m1-m0:+.2f} 分。'
 f'这些是评论样本变化，不代表餐厅实际营收、客流或因果关系。')

def offline_answer(rows,evidence,query):
 if not rows:return '当前筛选范围还没有评论，暂时无法分析。可以换个城市、菜系或年份再试试。'
 q=str(query);n=len(rows);av=sum(float(r['rating']) for r in rows)/n
 bad=[r for r in rows if float(r['rating'])<=2]
 if any(x in q for x in ('差评','抱怨','负面','问题','避坑')):
  neg=len(bad)
  mentions=[]
  for name,words in [('服务','service|staff|waiter|rude|服务'),('味道','taste|food|flavor|bland|味道|口味'),('价格','price|expensive|worth|价格|贵'),('排队','wait|waiting|line|排队'),('环境','atmosphere|ambience|noisy|环境')]:
   score=sum(any(w in str(r['text']).lower() for w in words.split('|')) for r in bad)
   if score:mentions.append((name,score))
  mentions.sort(key=lambda x:x[1],reverse=True)
  summary='、'.join(f'{name}（{count}条提及）' for name,count in mentions[:3]) or '尚不能归纳出稳定的抱怨主题'
  result=f'当前共 {n:,} 条评论，其中 1–2 星差评 {neg:,} 条，占 {neg/n*100:.1f}%。差评里出现较多的话题是：{summary}。这些只是关键词提及次数，并非自动认定投诉成立。'
 elif any(x in q for x in ('最好','最高','推荐','哪种菜','口碑','菜系')) and not any(x in q for x in ('趋势','最近','上升','下降')):
  groups=defaultdict(list)
  for r in rows:groups[r['cuisine']].append(float(r['rating']))
  top=sorted(((k,len(v),sum(v)/len(v)) for k,v in groups.items() if len(v)>=max(8,int(n*.01))),key=lambda x:x[2],reverse=True)
  if not top:result='当前各菜系评论量较少，暂时不能比较口碑排名。'
  else:result='当前样本中评分靠前的是 '+ '、'.join(f'{k} {sc:.2f}★（{m}条评论）' for k,m,sc in top[:3])+'。这是历史评论平均分，不等于实时餐厅星级；分差很小时，不建议据此认定高下。'
 elif any(x in q for x in ('趋势','最近','上升','下降','变化','变好')):
  months=defaultdict(list)
  for r in rows:months[r['date'][:7]].append(float(r['rating']))
  dates=sorted(months);now=dates[-3:];before=dates[-6:-3]
  if not before or not now:result=f'当前平均分为 {av:.2f}★，但历史月份不足，无法判断最近有没有变化。'
  else:
   cur=[v for t in now for v in months[t]];old=[v for t in before for v in months[t]]
   s1=sum(cur)/len(cur);s0=sum(old)/len(old);diff=s1-s0
   trend='略有上升' if diff>=.05 else ('有所下降' if diff<=-.05 else '变化不明显')
   result=f'最近 3 个有评论月份的均分为 {s1:.2f}★（{len(cur)}条），之前 3 个月为 {s0:.2f}★（{len(old)}条），相差 {diff:+.2f} 分，整体来看{trend}。这只能描述评论样本变化，不能说明造成变化的原因。'
 else:
  result=f'你目前筛选了 {n:,} 条历史评论，评论均分 {av:.2f}★，好评（4–5 星）占 {sum(float(r["rating"])>=4 for r in rows)/n*100:.1f}%。如果想挑选美食，可以进一步询问菜系排名、最近口碑或差评主题。'
 if evidence:
  r=evidence[0]
  result+=f'\n\n可核查评论 [{r["id"]}]：{str(r["text"])[:125]}'
 return result

def llm_answer(query, filters, context, config, meta):
 url=str(config.get('base_url','')).strip().rstrip('/')+'/chat/completions'
 key=str(config.get('api_key','')).strip()
 if not key:return None
 system=(
  '你是 FoodScope 的餐饮口碑助手。只根据本地工具提供的统计摘要回答。'
  '保留筛选条件和样本量，不能编造餐厅、数字、评论或引用。'
  '历史评分与相关性只能用于描述样本。用简明中文回答。'
 )
 user=json.dumps(dict(question=query,filters=filters,data_mode=meta.get('mode'),
                      statistical_summary=context),ensure_ascii=False)
 body={'model':config.get('model') or 'deepseek-chat','messages':[{'role':'system','content':system},{'role':'user','content':user}],'temperature':.25,'max_tokens':600}
 req=urllib.request.Request(url,data=json.dumps(body).encode(),headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method='POST')
 with urllib.request.urlopen(req,timeout=35) as res: obj=json.loads(res.read())
 return obj['choices'][0]['message']['content']

PUBLIC_FILES = ('/', '/index.html', '/app.js', '/styles.css', '/city-guide.js', '/city-atlas.json', '/cuisine-plates.jpg', '/favorites.js', '/favorites.css')

class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT),**kwargs)
 def end_headers(self):
  # Prevent a refreshed V2 HTML page from mixing with stale V1 CSS/JS.
  self.send_header('Cache-Control','no-store, max-age=0')
  super().end_headers()
 def send_json(self,obj,code=200):
  raw=json.dumps(obj,ensure_ascii=False).encode()
  self.send_response(code);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
 def do_GET(self):
  if self.path=='/api/data':
   try:self.send_json(read_data())
   except Exception as e:self.send_json({'error':str(e)},500)
   return
  if urlparse(self.path).path=='/api/analysis':
   data=read_data()
   filters={key: values[-1] for key,values in parse_qs(urlparse(self.path).query).items()}
   rows=filtered(data['reviews'],filters)
   cells=defaultdict(list)
   for row in rows:
    cells[row['city'],row.get('state',''),row['cuisine']].append(row)
   matrix=[dict(city=city,state=state,cuisine=cuisine,count=len(group),
                restaurants=len({row["business_id"] for row in group if row.get("business_id")}),
                mean=sum(row['rating'] for row in group)/len(group))
           for (city,state,cuisine),group in cells.items()]
   self.send_json({'data_mode':data['meta']['mode'], 'matrix':matrix, **summarize(rows), **exploration_data(rows)})
   return
  if self.path=='/api/status':
   config=read_config()
   self.send_json({'connected':bool(config.get('api_key','').strip()),'mode':read_data()['meta']['mode']})
   return
  if self.path.startswith('/config') or self.path.startswith('/.') or self.path.endswith('.py') or self.path.startswith('/data/'):
   self.send_error(403);return
  if self.path.split('?',1)[0] not in PUBLIC_FILES:
   self.send_error(404);return
  super().do_GET()
 def do_HEAD(self):
  if self.path.split('?',1)[0] not in PUBLIC_FILES:
   self.send_error(404);return
  super().do_HEAD()
 def do_POST(self):
  if self.path!='/api/chat':self.send_error(404);return
  try:
   n=int(self.headers.get('Content-Length',0))
   if n>30000:raise ValueError('请求内容过长')
   obj=json.loads(self.rfile.read(n));q=str(obj.get('question','')).strip()[:500];filters=obj.get('filters',{})
   if not q:raise ValueError('请输入问题')
   data=read_data()
   previous=obj.get('context')
   follow_up=re.search(r'最好|以上|这些|哪家|那家|推荐依据|更高|为什么|至少',q)
   if follow_up and isinstance(previous,dict) and previous.get('page_filters')==filters:
    filters={key:previous.get('filters',{}).get(key,value) for key,value in filters.items()}
   else:
    previous=None
   rows=filtered(data['reviews'],filters)
   from prepare_data import CITY, MAPPING
   cuisines = {alias:name for name, aliases in MAPPING if name!='其他餐饮' for alias in aliases}
   cuisines.update(DISH_CUISINES)
   cuisines.update({r['cuisine']:r['cuisine'] for r in data['reviews']})
   dish = mentioned_label(q,cuisines)
   if restaurant_request(q,dish) or previous:
    aliases = {**{r['city']:r['city'] for r in data['reviews']}, **CITY, '纽约':'New York'}
    filters = dict(filters)
    city = mentioned_label(q,aliases)
    if city:filters['city'] = aliases[city]
    if dish:filters['cuisine'] = cuisines[dish]
    threshold = re.search(r'([1-5](?:\.\d+)?)\s*(?:星|分|以上|或更高)',q)
    rows = filtered(data['reviews'],filters)
    minimum=float(threshold[1]) if threshold else float((previous or {}).get('minimum',0))
    matches = search_restaurants(rows,minimum)
    if previous and re.search(r'这些|哪家|那家|依据|为什么',q) and not threshold:
     ids=set(previous.get('ids',[]))
     matches=[row for row in search_restaurants(rows,minimum,len(ids)+len(rows))
              if row['business_id'] in ids]
    evidence = []
    for match in matches:
     reviews = [r for r in rows if r.get('business_id') == match['business_id']]
     for candidates in ([r for r in reviews if r['rating'] >= 4],
                        [r for r in reviews if r['rating'] <= 2]):
      evidence.extend(retrieval(candidates,q,{},limit=1))
    scope = ' · '.join(str(filters[k]) for k in ('city','cuisine','year')
                       if filters.get(k) and not str(filters[k]).startswith('全部')) or '全部城市'
    if matches:
     action = '可以换店比较，也可以按话题翻看食客原评。' if len(matches) > 1 else '可以按话题翻看这家店的食客原评。'
     answer = f'{scope}，找到 {len(matches)} 家餐厅。{action}'
    else:
     answer = f'{scope}暂时没有可推荐的餐厅。试试其他菜系，或放宽评分和年份条件。'
    if dish and dish != cuisines[dish]:
     answer += f' “{dish}”按{cuisines[dish]}类别查找，具体菜品供应需查看店内菜单。'
    self.send_json(dict(answer=answer, recommendations=matches, evidence=evidence,
                        tools=['search_restaurants','search_reviews'],
                        filters=filters, minimum=minimum, mode='local',data_mode=data['meta']['mode']))
    return
   evidence=retrieval(rows,q,{})
   tool=analysis_plan(q)
   result=run_analysis_tool(tool,rows,q) if tool else None
   local_answer=offline_answer(rows,[],q)
   model_summary=dict(summary=analytics(rows,q),local_answer=local_answer)
   if result:
    model_summary['tool']=tool
    model_summary['result']={key:value for key,value in result.items() if key!='points'}
   conf=read_config()
   mode='local';warn=''
   try:
    ans=llm_answer(q,filters,model_summary,conf,data['meta'])
    if ans:mode='model'
   except Exception as e:
    warn='模型接口暂时不可用，已切换到本地统计与评论检索。';ans=None
   if not ans:
    if result and result['chart']=='scatter':
     coefficient=result['pearson']
     ans=(f"在 {result['correlation_sample']} 家有完整数据的餐厅中，历史商家评分与总评论量的 Pearson r 为 {coefficient:.3f}。相关性不代表因果。"
          if coefficient is not None else "当前餐厅样本不足，无法计算相关系数。")
    elif result and result['chart']=='ranking' and result['values']:
     ans='历史评论均分与样本量：'+'、'.join(f"{item['name']} {item['mean']:.2f} 星（{item['count']} 条）" for item in result['values'])+'。'
    elif result and result['chart'] in ('box','violin'):
     ans='按菜系比较评论中位数与四分位距。'+('、'.join(f"{group['name']} 中位数 {group['stats']['median']:.1f} 星，IQR {group['stats']['iqr']:.1f}（{group['n']} 条）" for group in result['distributions']) or '当前筛选没有评论。')
    else:
     ans=offline_answer(rows,evidence,q)
   evid=[{k:r.get(k) for k in ('id','date','rating','text','restaurant','cuisine','city','source_row')} for r in evidence]
   self.send_json({'answer':ans,'evidence':evid,'mode':mode,'warning':warn,'data_mode':data['meta']['mode'],'count':len(rows),'analysis':result,'tools':([tool] if tool else [])+['search_reviews']})
  except Exception as e:self.send_json({'error':str(e)},400)

if __name__=='__main__':
 requested_port=int(sys.argv[1]) if len(sys.argv)>1 else 8765
 try:
  httpd=ThreadingHTTPServer(('127.0.0.1',requested_port),Handler)
 except OSError as exc:
  # A different FoodScope version may already be listening on 8765.
  if len(sys.argv)>1:raise
  httpd=ThreadingHTTPServer(('127.0.0.1',0),Handler)
  print('默认端口已被占用，自动换用空闲端口。',flush=True)
 port=httpd.server_address[1]
 address=f'http://127.0.0.1:{port}/?v=20261028-v3'
 print('FoodScope V3 (V2 layout, cache fixed):',address,flush=True)
 print('数据源:',read_data()['meta']['title'],'| API 配置: config.local.json',flush=True)
 # Open the URL only after successful server binding.
 threading.Timer(.6,lambda:webbrowser.open_new_tab(address)).start()
 if not (ROOT/'data'/'real.json').exists():
  def acquire():
   try:
    from prepare_data import main
    main()
    print('真实数据下载与清洗完成，页面会自动刷新。',flush=True)
   except Exception as e:print('自动获取公开数据未成功，继续使用合成演示样本:',str(e)[:180],flush=True)
  threading.Thread(target=acquire,daemon=True).start()
 httpd.serve_forever()
