const assert=require('node:assert/strict');
const test=require('node:test');
const { identifiantMembre, ipClient, motDePasseValide, createConnexionGuard }=require('../api/connexion');

test('member IDs accept decimal text and preserve PostgreSQL bigint precision',()=>{
  assert.equal(identifiantMembre('00010000'),'10000');
  assert.equal(identifiantMembre('9223372036854775807'),'9223372036854775807');
  for (const invalid of ['9223372036854775808','0','-10000','1e4','membre@example.test',10000,null])
    assert.equal(identifiantMembre(invalid),null);
});

test('forwarded IP is accepted only from the configured local proxy',()=>{
  const request=(remote,forwarded)=>({socket:{remoteAddress:remote},headers:{'x-forwarded-for':forwarded}});
  assert.equal(ipClient(request('127.0.0.1','192.0.2.4'),true),'192.0.2.4');
  assert.equal(ipClient(request('127.0.0.1','192.0.2.4'),false),'127.0.0.1');
  assert.equal(ipClient(request('192.0.2.9','192.0.2.4'),true),'192.0.2.9');
  assert.equal(ipClient(request('127.0.0.1','192.0.2.4, 192.0.2.9'),true),'127.0.0.1');
});

test('a missing hash still performs one scrypt verification with an invalid-account digest',async()=>{
  const hashes=[];
  const guard=createConnexionGuard({
    query:async()=>({rowCount:1}),hmac:x=>x,
    checkPw:async(password,hash)=>{hashes.push([password,hash]);return true;}
  });
  assert.equal(await guard.verifie('septABC',undefined),false);
  assert.equal(hashes.length,1);
  assert.match(hashes[0][1],/^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal(motDePasseValide('😃'.repeat(128)),true);
  assert.equal(await guard.verifie('x'.repeat(129),undefined),false);
  assert.equal(hashes.length,1);
});
