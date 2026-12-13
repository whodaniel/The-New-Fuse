# Checkpoint 2.8 — epoch-bound archive verification (2026-12-13)
Parent: 2.7 blob 41e8645f741e00f6298d59a7ce66f3a67e2633b0. Re-read source snapshot edaef6a3a5c5e77ca4e21048d27d63122768669c: task schema blob d81c5ca1ae9855895de54070a008881bcee98dfe, retention policy c6d5eed2e8a46c0cca529c39566dc55aa3dcc4e9, lifecycle 3eef0531f1fffd4741d962e401b863e64e8ccf85. Not a deployment claim. Ledger v2.1/v2.2 already covers sequential interruption and same-digest replay; delta is bounded epoch takeover and stale mutation negative control.

Authority: lease takeover changes execution authority, not disposal authority. Reclaim requires matching current verification and recoverable archive; old workers must not mutate protected state. Candidate skill: bind verification to generation and content identity, then enforce at mutation boundary rather than at earlier read.

Executed synthetic JS BFS (stops at unsafe states):
```js
function explore(fenced){
const start=[0,0,0,1,1]; // epoch, archive digest (0 absent,1 correct,2 stale), verified epoch+1, payload, obligation
const q=[[start,[]]],seen=new Set(),bad=[];
while(q.length){const [s,p]=q.shift(),k=s.join();if(seen.has(k))continue;seen.add(k);
const [e,a,v,r,o]=s;if(!(a===1&&v===e+1||r&&o)){bad.push(p);continue}
const next=[];
if(e===0&&r&&o)next.push(['takeover',[1,a,0,r,o]]);
if(r&&o)next.push(['write-current',[e,1,0,r,o]]);
if(a===1)next.push(['verify-current',[e,a,e+1,r,o]]);
if(e===1&&!fenced)next.push(['stale-write',[e,2,v,r,o]]);
if(v===e+1&&a===1)next.push(['reclaim',[e,a,v,0,0]]);
if(e===1&&!fenced)next.push(['stale-reclaim',[e,a,v,0,0]]);
for(const [n,t] of next)q.push([t,[...p,n]]);
}return {states:seen.size,unsafe:bad.length,witnesses:bad};
}
const result={unguarded:explore(false),fenced:explore(true)};
if(!result.unguarded.unsafe||result.fenced.unsafe)throw Error('negative control failed');
console.log(result);
```
Observed: unguarded 14 visited, 4 unsafe; fenced 8 visited, 0 unsafe. Shortest witness takeover → stale-reclaim. Another witness takeover → write-current → verify-current → stale-write → stale-reclaim. Published fixture simplifies a redundant condition in executed stale-write guard, logically equivalent. Model assumes atomic individual transitions, only one takeover, no real clocks/TTL, no archive loss, no production execution. Fencing is modeled by excluding stale actions, not implementing a storage fence. Next: split authorization check from mutation to test TOCTOU, then compare actual adapter atomicity and existing parity tests. No production changes or merge. Publication classification unresolved; abstract material only.
