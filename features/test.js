'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {liveBunker,cellsOf,polygon,snapshotFresh,formatGrid}=require('./app.js');
const now=Date.parse('2026-12-01T01:00:00Z');
const data={status:'online',generated_at:'2026-12-01T00:59:30Z',world_size:16384,cell_metres:625,bunker:{at:'2026-12-01T00:59:00Z',visible_until:'2026-12-01T01:03:00Z',grid:'072106',pin:'0042',x:7216,z:5707},heat:{windows:{'15':[[1,2,4],[1,2,1],[-1,1,1],[27,1,2],[2,3,7],[26,26,2],[3,4,1]]}}};
test('real metre cells; bad and duplicate cells rejected',()=>{assert.deepEqual(cellsOf(data,'15'),[[1,2,4],[26,26,2],[3,4,1]]);assert.deepEqual(polygon([1,2,4],16384),[[625,1250],[1250,1250],[1250,1875],[625,1875]]);assert.deepEqual(polygon([26,26,2],16384),[[16250,16250],[16384,16250],[16384,16384],[16250,16384]])});
test('bunker leading zeros and expiration',()=>{assert.equal(liveBunker(data,now).pin,'0042');assert.equal(formatGrid('072106'),'072 106');assert.equal(liveBunker(data,now+240000),null);assert.equal(liveBunker({...data,status:'inactive'},now),null);assert.equal(liveBunker({...data,bunker:{...data.bunker,pin:42}},now),null);assert.equal(liveBunker({...data,bunker:{...data.bunker,visible_until:'2026-12-01T02:00:00Z'}},now),null)});
test('stale and missing telemetry does not show live code',()=>{assert.equal(snapshotFresh({},now),false);assert.equal(snapshotFresh(data,now+3600000),false);assert.equal(liveBunker({...data,generated_at:'2026-11-30T23:00:00Z'},now),null)});
