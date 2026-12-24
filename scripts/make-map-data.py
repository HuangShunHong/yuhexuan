# -*- coding: utf-8 -*-
"""从 ai_travel_agent/map_data 生成网站用的轻量地图数据。"""
import csv, json, os, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, '..', 'ai_travel_agent', 'map_data')
OUT = os.path.join(ROOT, 'public', 'map')
os.makedirs(OUT, exist_ok=True)

# 1. 省级边界（DataV，GCJ-02）
src_prov = os.path.join(SOURCE, 'boundaries', 'datav', 'provinces.geojson')
shutil.copy2(src_prov, os.path.join(OUT, 'china-provinces.json'))
print('provinces:', round(os.path.getsize(os.path.join(OUT, 'china-provinces.json')) / 1024 / 1024, 2), 'MB')

# 2. 城市中心点
src_city = os.path.join(SOURCE, 'boundaries', 'datav', 'cities.geojson')
with open(src_city, encoding='utf-8') as f:
    geo = json.load(f)
centers = []
for feat in geo.get('features', []):
    p = feat.get('properties', {})
    center = p.get('center') or p.get('centroid')
    if not center:
        continue
    centers.append({
        'name': p.get('name', ''),
        'adcode': p.get('adcode', ''),
        'province': p.get('_province', ''),
        'level': p.get('level', ''),
        'lng': round(float(center[0]), 6),
        'lat': round(float(center[1]), 6),
    })
with open(os.path.join(OUT, 'city-centers.json'), 'w', encoding='utf-8') as f:
    json.dump(centers, f, ensure_ascii=False)
print('city centers:', len(centers))

# 3. 景点
src_attr = os.path.join(SOURCE, 'poi', 'travel-top10', 'china_top10_attractions.csv')
attrs = []
with open(src_attr, encoding='utf-8-sig', newline='') as f:
    for row in csv.DictReader(f):
        try:
            lng = float(row['lng'])
            lat = float(row['lat'])
        except (TypeError, ValueError):
            continue
        attrs.append({
            'city': row['city'],
            'rank': int(row['rank']) if str(row.get('rank', '')).isdigit() else 0,
            'name': row['name'],
            'type': row.get('type', ''),
            'address': row.get('address', ''),
            'lng': round(lng, 6),
            'lat': round(lat, 6),
        })
with open(os.path.join(OUT, 'attractions.json'), 'w', encoding='utf-8') as f:
    json.dump(attrs, f, ensure_ascii=False)
print('attractions:', len(attrs), round(os.path.getsize(os.path.join(OUT, 'attractions.json')) / 1024, 1), 'KB')
