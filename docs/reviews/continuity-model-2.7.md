# Continuity model checkpoint 2.7 — 2026-12-13

Source snapshot edaef6a3a5c5e77ca4e21048d27d63122768669c; read back omega-pass-2.6.md (blob 0ee7ffd61163c98f60625d14561522c219460077) and turn-end 2.5 (commit 3be3b4930e589aad98ebb8540b90325604303693). Task schema, retention policy and lifecycle blobs unchanged relative to earlier inspected snapshot. Existing shared ledger already documents analogous lifecycle findings and earlier sequential fixtures; do not claim novelty or duplicate those findings. Different repository revisions must not be treated as equivalent deployment.

Authority reconciliation: task completion is not resource disposal authority; lease expiry is not disposal authority; durable successor responsibility must retain discoverable payload until verified archival. Retention policy establishes preserve/verify/reclaim ordering. Publication classification remains unresolved; no implementation details included.

Executed isolated JavaScript fixture below. Boolean domain: 16 states, 7 safe; 4 safe live predecessors × 8 non-live successors = 32 candidate release transitions, 12 safe and 20 unsafe. This independently reproduces prior counts under explicit domain. BFS explores all reachable states of a four-Boolean abstraction, stopping at unsafe states; unguarded 15 visited, four unsafe states, shortest witnesses release; expire; persist/expire; persist/release/expire. Guarded 11 visited, zero unsafe. Guarded model assumes archive action produces a verified, durable, discoverable archive atomically; no real Redis, clocks, process kill, fencing or deployment verification. Interleaving of abstract operations only; no claim of production equivalence.

```js
const states=Array.from({length:16},(_,i)=>[8,4,2,1].map(b=>Boolean(i&b)));
const I=([l,o,a,r])=>r&&(l||o||a);
const releases=states.filter(s=>s[0]&&I(s)).flatMap(s=>states.filter(t=>!t[0]).map(t=>[s,t]));
const initial={live:true,obligation:false,payload:true,archive:false};
const safe=s=>s.archive||(s.payload&&(s.live||s.obligation));
const actions={persist:s=>({...s,obligation:true}),release:s=>({...s,live:false}),expire:s=>({...s,payload:false}),archive:s=>({...s,archive:s.payload||s.archive}),clear:s=>({...s,obligation:false})};
function explore(guarded){let q=[[initial,[]]],seen=new Set(),bad=[];while(q.length){let [s,p]=q.shift(),k=JSON.stringify(s);if(seen.has(k))continue;seen.add(k);if(!safe(s)){bad.push(p);continue;}for(let [n,f] of Object.entries(actions)){if(guarded&&((n==="release"&&!s.obligation&&!s.archive)||(n==="expire"&&!s.archive)||(n==="clear"&&!s.archive)))continue;q.push([f(s),[...p,n]])}}return {states:seen.size,bad};}
const result={booleanSafe:states.filter(I).length,releaseCandidates:releases.length,releaseSafe:releases.filter(([s,t])=>I(t)).length,unguarded:explore(false),guarded:explore(true)};
if(result.booleanSafe!==7||result.releaseCandidates!==32||result.releaseSafe!==12||result.guarded.bad.length!==0||!result.unguarded.bad.length)throw Error("unexpected result");
console.log(result);
```

Lesson / candidate skill: explicit transition-domain calibration and negative-control reachability; preserve executable witnesses rather than counts alone. Next split archive write/readback and obligation/payload persistence, model stale worker fencing and TTL, compare existing parity tests before proposing any changes. No production edits or merge. Native ledger protocol not invoked.
