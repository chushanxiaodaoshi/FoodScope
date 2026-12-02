"""Convert a sourced Yelp restaurant-review CSV into verifiable JSON.

Source is a 2026 research subset published on Zenodo:
https://doi.org/10.5281/zenodo.18723813
Use: python prepare_data.py [path/to/extracted.csv OR path/to/zip]
Without an argument, the script downloads the 3.7 MB ZIP via HTTPS.
No records are fabricated, interpolated, or backfilled.
"""
from pathlib import Path
import hashlib
import csv, json, urllib.request, datetime, re, io, zipfile, sys, unicodedata
ROOT=Path(__file__).parent; OUT=ROOT/'data'/'real.json'
SOURCE='https://zenodo.org/records/18723813/files/yelp_sentiment_master_dataset.zip?download=1'
DOI='https://doi.org/10.5281/zenodo.18723813'

def norm(x):return re.sub('[^a-z0-9]','',str(x).lower())
def choose(cols,*names):
 m={norm(k):k for k in cols}
 for n in names:
  if norm(n) in m:return m[norm(n)]
 return None

def parse_date(s):
 if not s:return ''
 s=str(s).strip().replace('Z','')
 if re.fullmatch(r'\d{2}-\d{2}-\d{2} \d{1,2}:\d{2}',s):
  try:return datetime.datetime.strptime(s,'%d-%m-%y %H:%M').date().isoformat()
  except ValueError:return ''
 for fmt in ('%Y-%m-%d','%Y-%m-%d %H:%M:%S','%Y-%m-%dT%H:%M:%S','%m/%d/%Y','%d/%m/%Y'):
  try:return datetime.datetime.strptime(s[:19] if '%H' in fmt else s[:10],fmt).date().isoformat()
  except ValueError:pass
 try:return datetime.datetime.fromisoformat(s[:19]).date().isoformat()
 except ValueError:return ''

MAPPING=[('披萨',['pizza','pizzeria']),('日料',['japanese','sushi','ramen']),('墨西哥菜',['mexican','tacos','tex-mex']),('咖啡甜点',['coffee','cafe','cafes','dessert','bakery']),('海鲜',['seafood','fish']),('烧烤',['barbeque','barbecue','bbq','steak']),('中餐',['chinese','dimsum','dim sum']),('亚洲融合',['thai','vietnamese','asian','korean','indian']),('意大利菜',['italian','pasta']),('美式',['american','burgers','sandwich']),('其他餐饮',['restaurant'])]
def cuisine_of(s):
 s=(s or '').lower()
 for label,keys in MAPPING:
  if any(re.search(r'\b'+re.escape(k)+r'\b',s) for k in keys):return label
 return '其他餐饮'

CITY={'Philadelphia':'费城','Tampa':'坦帕','New Orleans':'新奥尔良','Nashville':'纳什维尔','Tucson':'图森','Indianapolis':'印第安纳波利斯','Saint Louis':'圣路易斯','St. Louis':'圣路易斯','Reno':'里诺','Edmonton':'埃德蒙顿','Santa Barbara':'圣巴巴拉'}
def city_of(s):return CITY.get(str(s).strip(),str(s).strip() or '未知城市')

def read_csv_bytes(raw):
 for enc in ('utf-8-sig','utf-8','cp1252','latin-1'):
  try:return raw.decode(enc)
  except UnicodeError:continue
 raise ValueError('无法识别文本编码')

def locate_file(path):
 if path:
  p=Path(path).expanduser()
  if not p.exists():raise FileNotFoundError(p)
  return p.read_bytes(),p.name
 local=ROOT/'data'/'yelp_sentiment_master_dataset.zip'
 if local.exists():return local.read_bytes(),local.name
 request=urllib.request.Request(SOURCE,headers={'User-Agent':'FoodScope-edu/1.0'})
 with urllib.request.urlopen(request,timeout=60) as resp: raw=resp.read()
 local.parent.mkdir(exist_ok=True);local.write_bytes(raw)
 return raw,local.name

def main(path=None):
 raw,filename=locate_file(path)
 if zipfile.is_zipfile(io.BytesIO(raw)):
  with zipfile.ZipFile(io.BytesIO(raw)) as z:
   csvs=[n for n in z.namelist() if n.lower().endswith('.csv') and not n.startswith('__MACOSX')]
   if not csvs:raise ValueError('ZIP 中没有 CSV')
   name=max(csvs,key=lambda n:z.getinfo(n).file_size);raw=z.read(name);filename=name
 reader=csv.DictReader(io.StringIO(read_csv_bytes(raw)))
 cols=reader.fieldnames or []
 print('CSV 字段:',cols)
 dat=choose(cols,'date','review_date','reviewdate','review_datetime','review_timestamp')
 rate=choose(cols,'review_stars','reviewstars','stars_review','stars','rating','review_rating','user_rating')
 text=choose(cols,'review_text','reviewtext','text','content','review')
 rest=choose(cols,'business_name','businessname','restaurant_name','restaurantname','name')
 city=choose(cols,'city','business_city','businesscity')
 cats=choose(cols,'categories','category','cuisines','cuisine','business_categories')
 if not all([dat,rate,text]):raise ValueError('缺少评论日期/评分/文本字段；请检查打印的 CSV 字段并调整别名。')
 state=choose(cols,'state','business_state')
 business_rating=choose(cols,'stars_business','business_stars')
 business_count=choose(cols,'review_count','business_review_count')
 review_id=choose(cols,'review_id','Sl No')
 rows=[];seen=set();drop={'bad_date':0,'bad_rating':0,'duplicate':0,'empty_text':0};sources=[]
 for rowno,r in enumerate(reader,start=2):
  date=parse_date(r.get(dat));
  if not date:drop['bad_date']+=1;continue
  try:stars=float(str(r.get(rate,'')).replace('/5','').strip())
  except:drop['bad_rating']+=1;continue
  if not (1<=stars<=5):drop['bad_rating']+=1;continue
  content=(r.get(text) or '').strip()
  if not content:drop['empty_text']+=1;continue
  restaurant=(r.get(rest) or '未标注餐厅').strip() if rest else '未标注餐厅'
  cc=city_of(r.get(city)) if city else '未标注城市'
  c=cuisine_of(r.get(cats)) if cats else '其他餐饮'
  region=(r.get(state) or '').strip()
  categories=(r.get(cats) or '').strip()
  # This CSV has no Yelp business ID. Group by the observed source identity.
  identity=(restaurant.casefold(),cc.casefold(),region.casefold())
  bid=hashlib.sha256(json.dumps(identity,ensure_ascii=False).encode()).hexdigest()[:20] if restaurant!='未标注餐厅' and cc!='未知城市' else None
  def numeric(field, convert, low, high=float('inf')):
   try:
    value=convert(r.get(field) or '')
    return value if low<=value<=high else None
   except ValueError:
    return None
  signature=(date,stars,content,identity)
  if signature in seen:drop['duplicate']+=1;continue
  seen.add(signature)
  rows.append({'id':f'YELP-{rowno:06d}','date':date,'rating':stars,'text':content,'source_review_id':r.get(review_id),'business_id':bid,'state':region,'categories':categories,'business_stars':numeric(business_rating,float,1,5),'review_count':numeric(business_count,int,0),'restaurant':restaurant,'city':cc,'cuisine':c,'source_row':rowno})
 if not rows:raise ValueError('清洗后无有效数据')
 rows.sort(key=lambda r:r['date'])
 OUT.parent.mkdir(exist_ok=True)
 payload={'meta':{'mode':'real','title':'Yelp 餐饮评论研究样本','source':'Yelp Restaurant Reviews Sentiment Dataset (Zenodo 18723813)','source_url':DOI,'note':'历史样本，不是实时口碑；趋势按当期评论星级均值计算，评论量不等于客流量。引用对应原始 CSV 行号。','original_csv':filename,'drop':drop,'fields':'date/rating/text/restaurant/city/cuisine'},'reviews':rows}
 temporary=OUT.with_suffix('.tmp')
 temporary.write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf8')
 temporary.replace(OUT)
 print(f'已保存 {len(rows):,} 条真实评论至 {OUT.name}；清洗记录 {drop}')
 print('启动 start.bat / start.sh 后将自动优先使用真实数据。')
if __name__=='__main__':
 try:main(sys.argv[1] if len(sys.argv)>1 else None)
 except Exception as e:
  print('无法导入真实数据:',e)
  print('可以从 https://zenodo.org/records/18723813 手动下载 ZIP，再运行: python prepare_data.py 下载的.zip')
  raise SystemExit(1)
