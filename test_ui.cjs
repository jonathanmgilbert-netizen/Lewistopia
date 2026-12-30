const fs=require('fs'),vm=require('vm'),assert=require('assert');
let html=fs.readFileSync('component/index.html','utf8'),script=html.match(/<script>([\s\S]*)<\/script>/)[1];
const elements=new Map();
function el(id){if(!elements.has(id))elements.set(id,{textContent:'',innerHTML:'',disabled:false,style:{},classList:{values:new Set(),add(c){this.values.add(c)},remove(c){this.values.delete(c)},toggle(c,force){if(force)this.values.add(c);else this.values.delete(c)}},onclick:null});return elements.get(id)}
const ctx={console,Image:function(){},document:{getElementById:el,querySelectorAll:()=>[]},window:{parent:{postMessage(){}},addEventListener(){}},Math,requestAnimationFrame(){},setTimeout,clearTimeout};
vm.createContext(ctx);
// Define the actual JS without its asynchronous Streamlit startup.
let source=script.slice(0,script.indexOf('(async()=>{await bridgeReady;'));
vm.runInContext(source+`
globalThis.runUI=()=>{
 g={you:0,turn:0,phase:'play',rolled:true,stormPending:false,p:[{name:'Jon',hand:[8,3,5,2,4],cards:['pathfinder'],remaining:{trail:16,outpost:4,town:5},points:2,total:22,cardCount:1,used:false},{name:'Mira',bot:true,total:4,cardCount:0,points:2}],v:[],round:1,dice:[2,3],offer:null,logs:[],discard:[0,0]};
 let closed=gameHTML();mapPanel=true;let open=gameHTML();
 openCard(0,true);let card={title:$('expeditionTitle').textContent,text:$('expeditionDescription').textContent,enabled:!$('playCard').disabled};closeCard();
 g.stormPending=true;g.discard=[11,0];syncDiscard();
 let initial=$('discardProgress').textContent,enabled=$('confirmDiscard').disabled;
 discardPick=[5,1,2,1,2];syncDiscard();
 let win=resultVoiceFor({phase:'finished',winner:0,you:0}),lose=resultVoiceFor({phase:'finished',winner:0,you:1}),playing=resultVoiceFor({phase:'play',winner:0,you:0});
 return {win,lose,playing,closed,open,card,initial,enabled,selected:$('discardProgress').textContent,canSubmit:!$('confirmDiscard').disabled};
}
`,ctx);
let out=ctx.runUI();
assert(out.closed.includes('map-drawer')&&!out.closed.includes('id="zoomIn"'));
assert(out.open.includes('id="zoomIn"'));
let order=[...out.closed.matchAll(/class="resource" title="([^:]+):/g)].map(m=>m[1]);assert.deepEqual(order,['Firewood','White sand','Loons','Fish','Granite']);
assert(out.closed.includes('16 left')&&out.closed.includes('4 left')&&out.closed.includes('5 left'));
assert.equal(out.card.title,'Pathfinder');assert(out.card.text.includes('2 firewood')&&out.card.enabled);assert.equal(out.initial,'0 / 11 selected');assert(out.enabled);assert.equal(out.selected,'11 / 11 selected');assert(out.canSubmit);
assert(out.closed.includes('Chapel')&&out.closed.includes('Cathedral')&&out.closed.includes('12 crowns to win'));
assert.equal(out.win.phrase,'Well played my noble friend');assert.equal(out.win.file,'winner.mp3');assert.equal(out.lose.phrase,'You have been a worthy opponent');assert.equal(out.lose.file,'loser.mp3');assert.equal(out.playing,null);
for(const f of ['firewood.jpg','white-sand.jpg','loons.jpg','fish.jpg','granite.jpg','winner.mp3','loser.mp3'])assert(fs.statSync('component/'+f).size>1000);
console.log('Lewistopia UI and per-seat voice routing passed: hidden/docked zoom controls, resource ordering, stocks, card text, and live discard count.');
