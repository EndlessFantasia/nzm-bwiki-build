import assert from 'node:assert/strict';
import {readReleaseJson} from '../runtime/native-json.ts';

const originals = globalThis.fetch;
const create = (value,type='application/json') => new Response(type.startsWith('text/')?value:JSON.stringify(value),{headers:{'Content-Type':type}});
const fragments = ['{"tree":{"value":"', '你好"}}'];
const responses = new Map([
 ['plain',()=>create({tree:{value:'abc'}})],
 ['envelope',()=>create({chunk:'{"tree":{"value":"abc"}}'})],
 ['first',()=>create({chunk:fragments[0]})],
 ['second',()=>create({chunk:fragments[1]})],
 ['shard',()=>create({'/weapons':'{"tree":{"value":"abc"}}'})],
 ['text',()=>create('{"tree":{"value":"abc"}}','text/plain')],
 ['wiki-text',()=>create('{"tree":{"value":"abc"}}','text/x-wiki')],
 ['bad',()=>create({wrong:'shape'})],
]);
globalThis.fetch=async url=>responses.get(url)?.()??new Response('',{status:404});
try {
 const expected={tree:{value:'abc'}};
 assert.deepEqual(await readReleaseJson('plain'),expected);
 assert.deepEqual(await readReleaseJson('envelope'),expected);
 assert.deepEqual(await readReleaseJson('envelope',['envelope']),expected);
 assert.deepEqual(await readReleaseJson('first',['first','second']),{tree:{value:'你好'}});
 assert.deepEqual(JSON.parse((await readReleaseJson('shard'))['/weapons']),expected);
 assert.deepEqual(await readReleaseJson('text'),expected);
 assert.deepEqual(await readReleaseJson('wiki-text'),expected);
 await assert.rejects(readReleaseJson('first',['first','bad']),/Invalid release JSON parts/);
 await assert.rejects(readReleaseJson('missing'),/404/);
 console.log('9 native JSON envelope/parts/shard/text checks passed.');
}finally{globalThis.fetch=originals;}
