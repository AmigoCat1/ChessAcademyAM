"""Start a private test server in public mode before running this HTTP check."""
import json, sys, time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError
from urllib.request import Request, urlopen

base=sys.argv[1].rstrip('/')+'/'
def call(path,cookie='',data=None,method=None):
    return urlopen(Request(base+path,data=json.dumps(data).encode() if data else None,method=method,
                           headers={'Cookie':cookie,'Content-Type':'application/json'}),timeout=15)

def analyse(i):
    return json.load(call('api/jobs',cookies[i],{'kind':'review','pgn':games[i],'settings':{'depth':6}}))['id']

games=['1. e4 e5 *','1. d4 d5 *','1. c4 e5 *','1. Nf3 d5 *','1. b3 e5 *']
cookies=[call('').headers['Set-Cookie'].split(';')[0] for _ in games]
assert len(set(cookies))==len(games)
start=time.monotonic()
with ThreadPoolExecutor(5) as pool:
    ids=list(pool.map(analyse,range(len(games))))
for i,id in enumerate(ids):
    for method in ('GET','DELETE'):
        try:call('api/jobs/'+id,cookies[(i+1)%5],method=method)
        except HTTPError as e:assert e.code==404
        else:raise AssertionError('Cross-user access')
    while time.monotonic()-start<60:
        job=json.load(call('api/jobs/'+id,cookies[i]))
        if job['status']=='done':break
        time.sleep(.1)
    assert job['result']['moves'][0]['san']==games[i].split()[1]
print(f'5 isolated visitors, 5 completed reviews, 10 denied foreign requests, {time.monotonic()-start:.2f}s')
