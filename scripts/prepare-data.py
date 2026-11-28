"""Build the static itinerary from CPKC's public viewer exports and PDF text."""
import argparse
import datetime as dt
import json
import pathlib
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('route', type=pathlib.Path)
parser.add_argument('stops', type=pathlib.Path)
parser.add_argument('pdf_text', type=pathlib.Path)
parser.add_argument('--basemap', type=pathlib.Path)
args = parser.parse_args()
dist = pathlib.Path(__file__).resolve().parents[1] / 'dist'

def write(name, data):
    (dist / name).write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf-8')

def date_of(unix_millis):
    return dt.datetime.fromtimestamp(unix_millis / 1000, dt.timezone.utc).date().isoformat()

# Compare every published date/time pair, including repeated time slots on
# separate lines. The pagination repeats the Josephburg row once.
pdf_slots = re.findall(r'^ *(\d{1,2}/\d{1,2}/2026) +(\d\d:\d\d) - (\d\d:\d\d) +(.+)$', args.pdf_text.read_text(), re.M)
expected = {(dt.datetime.strptime(d,'%m/%d/%Y').date().isoformat(), start, end, re.split(r'\s{2,}', tail)[0].strip().split(',')[0]) for d,start,end,tail in pdf_slots}
assert len(pdf_slots) == 101 and len(expected) == 100, (len(pdf_slots),len(expected))
features = json.loads(args.stops.read_text())['features']
stops = []
for f in features:
    p = f['properties']
    if p['TrainRoute'] != 'Canada':
        continue
    town, region = p['Name'].rsplit(', ', 1)
    assert len(f['geometry']['coordinates']) == 2 and region
    lon, lat = f['geometry']['coordinates']
    day = date_of(p["ArrivalDate"])
    start, end = re.findall(r"\d\d:\d\d", p["EventTimeRange"])
    expected.remove((day, start, end, town))
    # The layer uses some daylight-savings labels for winter events. Apply
    # winter offsets from the locality instead, including 2026 BC changes.
    offset = {'EST':5,'CDT':6,'CST':6,'MDT':7,'PDT':7}[p['TimeZone']]
    if town == 'Golden':
        offset = 6
    address = ' '.join((p['Address'] or '').split())
    comment = ' '.join((p['LocationDescription'] or '').split())
    item = dict(id=re.sub(r'[^a-z\d]+','-', town.lower().replace('é','e').replace('è','e')).strip('-'),
            town=town, region=region, code=p['ProvinceState'].strip(), day=day, start=start, end=end,
            offset=offset, address=address, artist=p['Artist'], coordinates=[round(lat,6),round(lon,6)])
    if town == 'Josephburg':
        item['address'] = 'Moyer Recreation Centre, 54596 Range Road 215'
        item['note'] = 'Free passes and wristbands required. No drive-up viewing.'
        item['info'] = 'https://www.strathcona.ca/holidaytrain'
    elif comment and comment.casefold() not in address.casefold():
        item['note'] = comment
    stops.append(item)
assert not expected and len(stops) == len({s['id'] for s in stops}) == 100
write('stops.json', sorted(stops, key=lambda s:(s['day'], s['start'])))

# Keep all surveyed vertices. Polyline encoding quantizes geographic
# coordinates to 1e-6 degrees (roughly 11 cm) for a small browser payload.
def number(n):
    u = n * 2 if n >= 0 else -n * 2 - 1
    result = ''
    while u >= 32:
        result += chr((u & 31) + 95)
        u >>= 5
    return result + chr(u + 63)

def line_code(line):
    prev_lat = prev_lon = 0
    result = []
    for lon,lat in line:
        lat,lon = round(lat * 1e6),round(lon * 1e6)
        result.append(number(lat-prev_lat) + number(lon-prev_lon))
        prev_lat,prev_lon = lat,lon
    return ''.join(result)

lines = []
for f in json.loads(args.route.read_text())['features']:
    if f['properties']['Route'] != 'Canada':
        continue
    g = f['geometry']
    lines.extend([g['coordinates']] if g['type'] == 'LineString' else g['coordinates'])
assert len(lines) >= 165 and all(len(line) >= 2 for line in lines)
write('route.json', [line_code(line) for line in lines])
print(f'{len(stops)} verified stops, {len(lines)} route shapes, {sum(map(len,lines))} vertices')
if args.basemap:
    src = json.loads(args.basemap.read_text())
    keys = {'Canada','United States of America','Mexico','Greenland','Cuba','Bahamas','Haiti','Dominican Republic','Russia'}
    write('basemap.json',{'type':'FeatureCollection','features':[
         {'type':'Feature','properties':{},'geometry':f['geometry']}
         for f in src['features'] if f['properties']['ADMIN'] in keys]})
