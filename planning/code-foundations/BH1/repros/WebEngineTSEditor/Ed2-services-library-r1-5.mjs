// logic copied verbatim from _rememberOpfs / forgetRecent
const MAX_RECENTS=10; const idb=new Map(); const opfs=new Set();
async function remember(id,t){opfs.add(id);const known=[...idb.values()];const e={id,openedAt:t,kind:'browser'};idb.set(id,e);
 const sorted=[e,...known.filter(r=>r.id!==id)].sort((a,b)=>b.openedAt-a.openedAt);
 for(const o of sorted.slice(MAX_RECENTS)) idb.delete(o.id);}
const forget=id=>idb.delete(id);
for(let i=1;i<=11;i++) await remember('p'+i,i);
const reach=id=>idb.has(id);
let fail=0;
if(opfs.has('p1')&&!reach('p1')){console.log('FAIL: p1 in OPFS but evicted from index');fail++}
forget('p5'); if(opfs.has('p5')&&!reach('p5')){console.log('FAIL: p5 in OPFS but forgotten, no index');fail++}
process.exit(fail?1:0);
