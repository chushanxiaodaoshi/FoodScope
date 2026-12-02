"""Deterministic SYNTHETIC, clearly labeled preview data; not for factual claims."""
import json, random, math, datetime, pathlib
R=random.Random(20261028)
CITIES=['费城','坦帕','新奥尔良','纳什维尔','图森']
CUISINES=['披萨','美式','墨西哥菜','日料','咖啡甜点','海鲜','亚洲融合','烧烤']
NAMES=['Olive & Stone','North Pier Kitchen','Miso Story','The Little Oven','Harbor Table','Saffron House','Corner & Co.','The Ember Room','Juniper Cafe','La Plaza','Mellow Spoon','Salt & Citrus','Mango Alley','Foundry Kitchen','Blue Olive','West End Diner','Rice & Ritual','Maple & Rye','The Good Fork','Sunday Market','Basil Street','Nori House','Mesa Verde','Sea & Soil','Cloud Nine Coffee','Local Hearth','Sunset Table','Redwood Grill','Cedar & Lime','Pineapple Club']
phrases={
 'pos':['The food tasted fresh and the staff were genuinely friendly.','Really enjoyable dinner, thoughtful service and a relaxed atmosphere.','Generous portions, reasonable wait time and great flavors.','Excellent little place, especially the signature dishes.','Tasty dishes and a cozy space, will come back with friends.','Good value for money and very attentive service.'],
 'neg':['The food was rather bland and the service took too long.','Prices felt too high for what we received.','Nice space but the meal was disappointing and the portions small.','We waited for ages and the order arrived cold.','The flavors were okay but service was inattentive.','Too crowded and noisy, difficult to enjoy the meal.'],
 'neu':['Decent meal, a few dishes stood out but others were average.','Good location, but the wait was longer than expected.','Nice decor, ordinary food, fair experience overall.']}
start=datetime.date(2023,1,1); end=datetime.date(2025,12,31)
rows=[]
for i in range(3800):
 d=start+datetime.timedelta(days=R.randrange((end-start).days+1))
 city=R.choice(CITIES); cuisine=R.choice(CUISINES)
 trend=(d.year-2023)*.07 + math.sin((d.month+int(CUISINES.index(cuisine))*1.7)/3.2)*.17
 positive=.70+trend*.12+(CUISINES.index(cuisine)-4)*.005
 rating=R.choices([1,2,3,4,5],[.06,.07,.16,max(.10,.40+trend*.10),max(.10,.31+trend*.05)])[0]
 k='pos' if rating>=4 else 'neu' if rating==3 else 'neg'
 text=R.choice(phrases[k]); name=NAMES[(CITIES.index(city)*5+CUISINES.index(cuisine)*3+i//87)%len(NAMES)]
 rows.append({'id':f'DEMO-{i+1:05d}','date':d.isoformat(),'rating':rating,'text':text,'restaurant':name,'city':city,'cuisine':cuisine,'source_row':i+1})
rows.sort(key=lambda r:r['date'])
data={'meta':{'mode':'demo','title':'合成演示样本','source':'DEMO / Synthetic generated in generate_demo.py','source_url':'','note':'所有数据均为程序生成的演示样本，不代表任何真实餐厅或城市口碑。','generated_at':'2026-10-28','fields':'date/rating/text/restaurant/city/cuisine'},'reviews':rows}
p=pathlib.Path(__file__).with_name('data')/'demo.json';p.parent.mkdir(exist_ok=True);p.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf-8');print(p,len(rows))
