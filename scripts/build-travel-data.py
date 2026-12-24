# -*- coding: utf-8 -*-
"""构建网站用的景区/行政区划数据。

数据源：
  map_data/boundaries/areacity/ok_data_level4.csv  （省/市/县/镇 四级名称与代码）
  map_data/boundaries/areacity/districts.geojson   （区县边界，用于空间匹配）
  map_data/poi/scenic-spots/scenic_spots_db.json   （5A/4A/3A 景区，含经纬度与详情）
输出：
  public/map/attractions.json      景区（省/市/县字段）
  public/map/admin-divisions.json  省/市/县/镇 四级树
  public/map/spot-stats.json       各级景区数量
  map_data/poi/scenic-spots/scenic_spots.csv
"""
import csv, io, json, os, re, collections
from shapely.geometry import shape, Point
from shapely.strtree import STRtree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, '..', 'ai_travel_agent', 'map_data')
OUT = os.path.join(ROOT, 'public', 'map')
os.makedirs(OUT, exist_ok=True)

ADMIN_CSV = os.path.join(SOURCE, 'boundaries', 'areacity', 'ok_data_level4.csv')
DISTRICTS = os.path.join(SOURCE, 'boundaries', 'areacity', 'districts.geojson')
SCENIC_JSON = os.path.join(SOURCE, 'poi', 'scenic-spots', 'scenic_spots_db.json')


def norm(name):
    value = str(name or '').strip()
    for suffix in ('特别行政区', '维吾尔自治区', '壮族自治区', '回族自治区', '自治区', '省', '市', '地区', '盟', '自治州', '自治县', '县', '区'):
        if value.endswith(suffix) and len(value) > len(suffix):
            value = value[: -len(suffix)]
            break
    return value


def build_admin():
    nodes = {}
    parent = {}
    roots = []
    with io.open(ADMIN_CSV, encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            node = {
                'code': row['id'],
                'name': row['name'],
                'level': {'0': 'province', '1': 'city', '2': 'county', '3': 'town'}[row['deep']],
                'children': [],
            }
            nodes[row['id']] = node
            parent[row['id']] = row['pid']
            if row['pid'] == '0':
                roots.append(node)
            elif row['pid'] in nodes:
                nodes[row['pid']]['children'].append(node)

    def compact(node):
        if node['children']:
            for child in node['children']:
                compact(child)
        else:
            node.pop('children', None)

    for root in roots:
        compact(root)

    with open(os.path.join(OUT, 'admin-divisions.json'), 'w', encoding='utf-8') as f:
        json.dump(roots, f, ensure_ascii=False, separators=(',', ':'))
    print('admin:', len(roots), 'provinces', round(os.path.getsize(os.path.join(OUT, 'admin-divisions.json')) / 1024 / 1024, 2), 'MB')
    return roots, nodes, parent


def build_indexes(roots):
    province_map = {}
    city_map = {}
    county_map = collections.defaultdict(list)
    for p in roots:
        province_map[norm(p['name'])] = p
        for c in p.get('children', []):
            city_map[(norm(p['name']), norm(c['name']))] = c
            for d in c.get('children', []):
                county_map[(norm(p['name']), norm(d['name']))].append((c, d))
    return province_map, city_map, county_map


def load_districts():
    geo = json.load(open(DISTRICTS, encoding='utf-8'))
    shapes = []
    ids = []
    for feature in geo.get('features', []):
        try:
            geom = shape(feature['geometry'])
            if not geom.is_valid:
                geom = geom.buffer(0)
            if geom.is_empty:
                continue
            shapes.append(geom)
            ids.append(str(feature['properties'].get('id', '')))
        except Exception:
            continue
    print('districts:', len(shapes))
    return STRtree(shapes), shapes, ids



def dedupe(rows):
    groups = {}
    for row in rows:
        name = re.sub(r'[（(].*?[））]', '', row['name'])
        name = re.sub(r'[\s·\-—_]', '', name)
        for prefix in (row.get('city'), row.get('province')):
            if prefix and name.startswith(prefix) and len(name) > len(prefix) + 1:
                name = name[len(prefix):]
        for token in ('旅游度假区', '风景名胜区', '旅游景区', '旅游区', '风景区', '名胜区', '景区', '国家', '公园'):
            name = name.replace(token, '')
        if len(name) < 2:
            continue
        key = (row['level'], row['province'], row['city'], row['county'], name)
        old = groups.get(key)
        if old is None:
            groups[key] = row
        else:
            old_score = (float(old.get('rating') or 0), len(old.get('intro') or ''))
            new_score = (float(row.get('rating') or 0), len(row.get('intro') or ''))
            if new_score > old_score:
                groups[key] = row
    return list(groups.values())
def main():
    roots, nodes, parent = build_admin()
    province_map, city_map, county_map = build_indexes(roots)
    tree, shapes, ids = load_districts()

    def locate(lng, lat):
        point = Point(float(lng), float(lat))
        try:
            for idx in tree.query(point):
                if shapes[idx].contains(point):
                    return ids[idx]
        except Exception:
            pass
        try:
            idx = tree.nearest(point)
            if shapes[idx].distance(point) < 0.6:
                return ids[idx]
        except Exception:
            pass
        return None

    data = json.load(open(SCENIC_JSON, encoding='utf-8'))
    spots = data.get('spots', [])
    details = {d['id']: d for d in data.get('details', [])}

    matched = {'province': 0, 'city': 0, 'county': 0}
    out = []
    csv_rows = []
    for item in spots:
        geo = item.get('geo') or []
        if len(geo) != 2:
            continue
        lng, lat = round(float(geo[0]), 6), round(float(geo[1]), 6)
        province = city = county = None
        # 优先用景区自带的省/市/区县名称匹配，名字对不上再用坐标落区县
        p_name = norm(item.get('province'))
        c_name = norm(item.get('city'))
        d_name = norm(item.get('district'))
        province = province_map.get(p_name)
        if province:
            candidates = county_map.get((p_name, d_name)) or county_map.get((p_name, c_name)) or []
            if candidates:
                city, county = candidates[0]
            else:
                city = city_map.get((p_name, c_name))

        if not county:
            code = locate(lng, lat)
            node = nodes.get(code) if code else None
            if node and node['level'] == 'county':
                county = node
                city = nodes.get(parent.get(node['code']))
                if city and city['level'] == 'city':
                    province = nodes.get(parent.get(city['code']))
                else:
                    city = None

        if province:
            matched['province'] += 1
        if city:
            matched['city'] += 1
        if county:
            matched['county'] += 1

        detail = details.get(item['id'], {})
        row = {
            'id': item['id'],
            'name': item['name'],
            'level': item.get('level', ''),
            'province': province['name'] if province else item.get('province', ''),
            'city': city['name'] if city else item.get('city', ''),
            'county': county['name'] if county else (item.get('district') or ''),
            'town': '',
            'provinceCode': province['code'] if province else '',
            'cityCode': city['code'] if city else '',
            'countyCode': county['code'] if county else '',
            'lng': lng,
            'lat': lat,
            'category': item.get('category', ''),
            'rating': item.get('rating', ''),
            'intro': (detail.get('guide_speech') or '')[:180],
            'route': (detail.get('classic_route') or '')[:220],
            'bestSeason': detail.get('best_season', ''),
            'duration': detail.get('duration', ''),
            'ticket': detail.get('ticket_info', ''),
            'tips': (detail.get('travel_tips') or '')[:200],
        }
        out.append(row)
        csv_rows.append({
            'id': row['id'], 'name': row['name'], 'level': row['level'],
            'province': row['province'], 'city': row['city'], 'county': row['county'],
            'town': row['town'], 'lng': row['lng'], 'lat': row['lat'],
            'category': row['category'], 'rating': row['rating'],
        })

    before = len(out)
    out = dedupe(out)
    print('dedupe:', before, '->', len(out))
    out.sort(key=lambda x: ({'5A': 0, '4A': 1, '3A': 2}.get(x['level'], 3), x['province'], x['name']))
    with open(os.path.join(OUT, 'attractions.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('spots:', len(out), round(os.path.getsize(os.path.join(OUT, 'attractions.json')) / 1024 / 1024, 2), 'MB')
    print('matched:', matched)

    stats = {
        'total': len(out),
        'levels': dict(collections.Counter(x['level'] for x in out)),
        'provinces': {},
    }
    for x in out:
        p = stats['provinces'].setdefault(x['province'], {'total': 0, '5A': 0, '4A': 0, '3A': 0})
        p['total'] += 1
        if x['level'] in p:
            p[x['level']] += 1
    with open(os.path.join(OUT, 'spot-stats.json'), 'w', encoding='utf-8') as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)
    print('levels:', stats['levels'])

    csv_path = os.path.join(SOURCE, 'poi', 'scenic-spots', 'scenic_spots.csv')
    with open(csv_path, 'w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(csv_rows[0].keys()))
        writer.writeheader()
        writer.writerows(csv_rows)
    print('csv:', csv_path)


if __name__ == '__main__':
    main()

