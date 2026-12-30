const assert=require('assert'),fs=require('fs'),vm=require('vm'),crypto=require('crypto');
const math=Object.create(Math);
const context={crypto:{randomUUID:()=>crypto.randomBytes(16).toString('hex')},Math:math,console};
vm.createContext(context);
vm.runInContext(fs.readFileSync('game.js','utf8')+`
globalThis.testV3=()=>{
 function check(x,msg){if(!x)throw Error(msg)}
 const forceSeven=()=>{let a=[0.34,0.51];Math.random=()=>a.length?a.shift():0.25};
 const random=Math.random;
 for(let n=0;n<=25;n++){
  Math.random=random;
  let g=create('Jon',0);g.p.push(player('Friend'));g.phase='play';g.p[0].hand=[n,0,0,0,0];
  forceSeven();action(g,0,'roll');
  let expected=n>7?Math.floor(n/2):0;
  check(g.discard[0]===expected,'Incorrect discard count for '+n);
  if(expected){
   try{action(g,0,'storm',{i:0});throw Error('Storm action accepted before discard')}catch(e){check(e.message.includes('discard'),'Storm rejection missing')}
   try{action(g,0,'discard',{counts:[expected-1,0,0,0,0]});throw Error('Too few supplies accepted')}catch(e){check(e.message.includes('exactly'),'Wrong discard validation')}
   action(g,0,'discard',{counts:[expected,0,0,0,0]});
   check(g.p[0].hand[0]===n-expected,'Incorrect remaining supplies for '+n)
  }
  action(g,0,'storm',{i:0});check(!g.stormPending,'Storm not resolved')
 }
 Math.random=random;
 let g=create('Jon',1);g.p.push(player('Friend'));g.phase='play';g.turn=1;g.p[0].hand=[2,2,2,2,2];g.p[1].hand=[9,0,0,0,0];g.p[2].hand=[3,3,3,0,0];
 forceSeven();bots(g);
 check(g.stormPending&&g.turn===1,'AI turn should pause for human discards');check(g.p[1].hand.reduce((a,b)=>a+b,0)===5,'AI did not discard four');
 check(g.discard.join(',')==='5,0,4','Multi-user discard counts wrong');
 try{action(g,0,'discard',{counts:[3,2,0,0,0]});throw Error('Invalid inventory accepted')}catch(e){check(e.message.includes('exactly'),'Invalid inventory not rejected')}
 action(g,2,'discard',{counts:[1,1,2,0,0]});bots(g);check(g.turn===1&&g.stormPending,'AI moved before final human discard');
 action(g,0,'discard',{counts:[1,1,1,1,1]});bots(g);check(g.turn===2&&!g.stormPending,'AI did not resume after last discard');
 check(g.p[0].hand.reduce((a,b)=>a+b,0)<=5,'Incorrect human discard balance');
 Math.random=random;
 let h=create('Jon',1);h.phase='play';h.rolled=true;h.p[0].hand=[12,12,12,12,12];
 check(pieceStock(h,0).trail===18&&pieceStock(h,0).outpost===6&&pieceStock(h,0).town===5,'Initial stock wrong');
 let v=bestOut(h,0,true);h.v[v].p=0;h.v[v].level=1;let e=bestTrail(h,0,v);h.e[e].p=0;
 check(pieceStock(h,0).trail===17&&pieceStock(h,0).outpost===5,'Built stock wrong');
 action(h,0,'town',{i:v});
 check(pieceStock(h,0).outpost===6&&pieceStock(h,0).town===4,'Town upgrade stock wrong');
 check(view(h,h.host).p[0].remaining.town===4,'Stock not sent to UI');
 let old=h.p[0].cards.length;action(h,0,'expedition');check(h.p[0].cards.length===old+1,'Buy expedition failed');
 h.p[0].cards=['pathfinder'];let before=[...h.p[0].hand];action(h,0,'card',{i:0});check(h.p[0].hand[0]===before[0]+2&&h.p[0].hand[3]===before[3]+2,'Pathfinder effect incorrect');
 return true
}
`,context);
assert(context.testV3());
console.log('V3 passed discard counts 0–25, multi-human/AI pause and resume, inventory validation, piece stock, town upgrade, expedition purchase and Pathfinder.');
