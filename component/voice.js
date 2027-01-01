/* Lewistopia voice chat: optional audio-only WebRTC mesh.
   Game RPCs carry only presence and signaling. No recordings or audio uploads. */
class LewistopiaVoice {
  constructor({rpc, getSession, requestSync, onLayout, root=document}) {
    this.rpc=rpc;this.getSession=getSession;this.requestSync=requestSync;this.onLayout=onLayout;
    this.root=root;this.$=id=>root.getElementById(id);
    this.id=null;this.joining=false;this.generation=0;this.stream=null;this.context=null;this.selfMeter=null;
    this.members=[];this.peers=new Map();this.outgoing=new Map();this.acks=new Set();this.handled=new Set();
    this.muted=false;this.note='';this.lastSync=0;this.counter=0;this.playBlocked=false;
    this.$('voiceJoin').onclick=()=>this.join();
    this.$('voiceMute').onclick=()=>this.toggleMute();
    this.$('voiceLeave').onclick=()=>this.disconnect(true,'Voice chat disconnected.');
    this.$('voiceRetry').onclick=()=>{this.disconnect(true,'');this.join()};
    this.$('voiceEnableSound').onclick=()=>this.enableSound();
    this.$('voiceAudio').setAttribute('aria-hidden','true');
    this.timer=setInterval(()=>this.updateSpeaking(),200);
    this.render();
  }
  show(el,visible){el.classList.toggle('hidden',!visible)}
  setRoom(){
    this.note='';this.render();
  }
  async join(){
    let room=this.getSession();if(!room||this.joining||this.id)return;
    if(!globalThis.RTCPeerConnection||!navigator.mediaDevices?.getUserMedia){
      this.note='Voice chat needs a supported browser and HTTPS microphone access.';this.render();return;
    }
    let gen=++this.generation;this.joining=true;this.note='Waiting for microphone permission…';this.render();
    let stream,context;
    try{
      try{let AC=globalThis.AudioContext||globalThis.webkitAudioContext;if(AC){context=new AC();this.context=context;context.resume().catch(()=>{})}}catch(e){}
      stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(gen!==this.generation||this.getSession()!==room){stream.getTracks().forEach(t=>t.stop());context?.close().catch(()=>{});return}
      if(!stream.getAudioTracks().length)throw Error('No microphone audio track is available.');
      this.stream=stream;this.context=context;this.selfMeter=this.makeMeter(stream);
      this.muted=false;this.note='Joining voice chat…';this.render();
      let snap=await this.rpc('voice',{...room,op:'join'});
      if(gen!==this.generation||this.getSession()!==room){
        if(snap?.joined)this.rpc('voice',{...room,op:'leave',voiceId:snap.id}).catch(()=>{});
        return;
      }
      if(!snap?.joined)throw Error('Voice chat could not be joined.');
      this.id=snap.id;this.joinRoom=room;this.lastSync=Date.now();this.joining=false;
      this.note='';this.accept(snap);this.requestSync();
      for(let track of stream.getAudioTracks())track.addEventListener('ended',()=>{if(this.stream===stream)this.disconnect(true,'Microphone disconnected. Join voice to try again.')});
    }catch(e){
      if(gen!==this.generation){if(stream&&this.stream!==stream)stream.getTracks().forEach(t=>t.stop());if(context&&this.context!==context)context.close().catch(()=>{});return}
      // A failed permission request may have created an AudioContext but no stream.
      if(stream&&this.stream!==stream)stream.getTracks().forEach(t=>t.stop());
      if(context&&this.context!==context)context.close().catch(()=>{});
      let denied=e?.name==='NotAllowedError'||e?.name==='SecurityError';
      this.disconnect(true,denied?'Microphone access was blocked. Allow microphone access for this Streamlit site, or try opening the game directly in Chrome or Edge.':e?.name==='NotFoundError'?'No microphone was found. Connect one and try again.':(e?.message||'Could not join voice chat.'));
    }
  }
  disconnect(notify=true,note=''){
    let oldId=this.id,room=this.joinRoom;
    ++this.generation;this.id=null;this.joinRoom=null;this.joining=false;
    for(let p of this.peers.values())this.closePeer(p);this.peers.clear();
    if(this.stream)this.stream.getTracks().forEach(t=>t.stop());this.stream=null;
    if(this.context)this.context.close().catch(()=>{});this.context=null;this.selfMeter=null;
    this.members=[];this.outgoing.clear();this.acks.clear();this.handled.clear();
    this.muted=false;this.playBlocked=false;this.note=note;
    if(notify&&oldId&&room)this.rpc('voice',{...room,op:'leave',voiceId:oldId}).catch(()=>{});
    this.render();
  }
  toggleMute(){
    if(!this.id||!this.stream)return;
    this.muted=!this.muted;
    this.stream.getAudioTracks().forEach(t=>{t.enabled=!this.muted});
    this.render();this.requestSync();
  }
  pollPayload(){
    if(!this.id)return null;
    return {voiceId:this.id,muted:this.muted,ack:[...this.acks].slice(-128),outgoing:[...this.outgoing.values()].slice(0,64)};
  }
  send(peer,kind,payload){
    if(!this.id||!this.peers.has(peer.id))return;
    // Bound the signaling queue; a persistent failure is shown as a reconnect option.
    if(this.outgoing.size>=256){peer.failed=true;this.render();return}
    let id=String(++this.counter);
    this.outgoing.set(id,{id,to:peer.id,kind,payload});this.requestSync();
  }
  accept(snapshot){
    if(!this.id)return;
    if(!snapshot?.joined){this.disconnect(false,'Voice session expired. Join voice chat again.');return}
    if(snapshot.id!==this.id)return; // stale response from a previous join
    this.lastSync=Date.now();
    for(let id of snapshot.accepted||[])this.outgoing.delete(id);
    this.members=Array.isArray(snapshot.members)?snapshot.members:[];
    let ids=new Set(this.members.filter(m=>m.id!==this.id).map(m=>m.id));
    for(let [id,p] of this.peers)if(!ids.has(id)){
      this.closePeer(p);this.peers.delete(id);
      for(let [mid,msg] of this.outgoing)if(msg.to===id)this.outgoing.delete(mid);
    }
    for(let member of this.members)if(member.id!==this.id&&!this.peers.has(member.id))this.createPeer(member);
    for(let msg of snapshot.messages||[]){
      this.acks.add(msg.id);
      if(this.handled.has(msg.id))continue;
      this.handled.add(msg.id);
      let peer=this.peers.get(msg.from);if(peer)this.handle(peer,msg);
    }
    // Sent acknowledgments are harmless to repeat; keep memory bounded.
    while(this.acks.size>128)this.acks.delete(this.acks.values().next().value);
    while(this.handled.size>512)this.handled.delete(this.handled.values().next().value);
    this.render();
  }
  createPeer(member){
    let pc;
    try{
      // Free, public STUN for discovering an internet-reachable address.
      // No TURN relay is configured, so some restrictive networks will fail.
      pc=new RTCPeerConnection({iceServers:[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}]});
    }catch(e){this.note='This browser could not create a voice connection.';this.render();return}
    let peer={id:member.id,pc,remoteReady:false,candidates:[],chain:Promise.resolve(),connected:false,failed:false,audio:null,meter:null,created:Date.now(),closed:false};
    this.peers.set(member.id,peer);
    pc.onicecandidate=e=>{if(e.candidate&&!peer.closed){let c=e.candidate.toJSON?e.candidate.toJSON():e.candidate;this.send(peer,'ice',{candidate:c.candidate,sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex,usernameFragment:c.usernameFragment})}};
    pc.ontrack=e=>{
      if(peer.closed||e.track.kind!=='audio')return;
      const stream=e.streams?.[0]||new MediaStream([e.track]);
      if(!peer.audio){
        peer.audio=this.root.createElement('audio');peer.audio.autoplay=true;peer.audio.playsInline=true;
        this.$('voiceAudio').append(peer.audio);
      }
      if(peer.meter)try{peer.meter.source.disconnect()}catch(e){}peer.audio.srcObject=stream;peer.meter=this.makeMeter(stream);
      Promise.resolve(peer.audio.play()).catch(()=>{this.playBlocked=true;this.render()});
    };
    let stateChange=()=>{
      if(peer.closed)return;
      peer.connected=pc.connectionState==='connected'||['connected','completed'].includes(pc.iceConnectionState);
      if(peer.connected)peer.failed=false;
      if(pc.connectionState==='failed'||pc.iceConnectionState==='failed')peer.failed=true;
      this.render();
    };
    pc.onconnectionstatechange=stateChange;pc.oniceconnectionstatechange=stateChange;
    try{for(let track of this.stream.getAudioTracks())pc.addTrack(track,this.stream)}catch(e){peer.failed=true;this.render();return}
    // Exactly one browser makes the initial offer; unique join IDs prevent glare.
    if(this.id<peer.id)this.enqueue(peer,async()=>{
      let offer=await pc.createOffer();if(peer.closed)return;
      await pc.setLocalDescription(offer);if(peer.closed)return;
      this.send(peer,'offer',{sdp:pc.localDescription.sdp});
    });
  }
  enqueue(peer,fn){
    peer.chain=peer.chain.then(async()=>{if(!peer.closed)await fn()}).catch(()=>{
      if(!peer.closed){peer.failed=true;this.render()}
    });
  }
  handle(peer,msg){
    this.enqueue(peer,async()=>{
      let pc=peer.pc;
      if(msg.kind==='ice'){
        if(!peer.remoteReady){if(peer.candidates.length<128)peer.candidates.push(msg.payload);return}
        await pc.addIceCandidate(msg.payload);return;
      }
      if(msg.kind==='offer'){
        // The browser with the smaller join ID is always the offerer.
        if(!(peer.id<this.id)||peer.remoteReady)return;
        await pc.setRemoteDescription({type:'offer',sdp:msg.payload.sdp});
        peer.remoteReady=true;
        for(let c of peer.candidates)await pc.addIceCandidate(c);
        peer.candidates=[];
        let answer=await pc.createAnswer();if(peer.closed)return;
        await pc.setLocalDescription(answer);if(peer.closed)return;
        this.send(peer,'answer',{sdp:pc.localDescription.sdp});
      }else if(msg.kind==='answer'){
        if(!(this.id<peer.id)||peer.remoteReady)return;
        await pc.setRemoteDescription({type:'answer',sdp:msg.payload.sdp});
        peer.remoteReady=true;
        for(let c of peer.candidates)await pc.addIceCandidate(c);
        peer.candidates=[];
      }
    });
  }
  closePeer(peer){
    peer.closed=true;
    if(peer.meter)try{peer.meter.source.disconnect()}catch(e){}
    if(peer.audio){peer.audio.pause();peer.audio.srcObject=null;peer.audio.remove()}
    if(peer.pc){peer.pc.ontrack=null;peer.pc.onicecandidate=null;peer.pc.onconnectionstatechange=null;peer.pc.oniceconnectionstatechange=null;peer.pc.close()}
  }
  makeMeter(stream){
    if(!this.context)return null;
    try{let source=this.context.createMediaStreamSource(stream),analyser=this.context.createAnalyser();analyser.fftSize=512;source.connect(analyser);return {source,analyser,buffer:new Float32Array(analyser.fftSize),last:0}}catch(e){return null}
  }
  speaking(meter){
    if(!meter||this.context?.state!=='running')return false;
    try{meter.analyser.getFloatTimeDomainData(meter.buffer);let sum=0;for(let v of meter.buffer)sum+=v*v;if(Math.sqrt(sum/meter.buffer.length)>.035)meter.last=Date.now();return Date.now()-meter.last<450}catch(e){return false}
  }
  async enableSound(){
    try{await this.context?.resume()}catch(e){}
    let blocked=false;for(let p of this.peers.values())if(p.audio)try{await p.audio.play()}catch(e){blocked=true}
    this.playBlocked=blocked;this.render();
  }
  updateSpeaking(){
    if(!this.id)return;
    if(Date.now()-this.lastSync>70_000){this.disconnect(true,'Voice connection timed out. Join again.');return}
    let changed=false;
    for(let p of this.peers.values())if(!p.connected&&!p.failed&&Date.now()-p.created>25_000){p.failed=true;changed=true}
    if(changed)this.render();
    for(let m of this.members){
      let chip=this.$('voiceMembers').querySelector('[data-peer="'+m.id+'"]');if(!chip)continue;
      let own=m.id===this.id,p=this.peers.get(m.id);
      let muted=own?this.muted:m.muted;
      let active=!muted&&(own?this.speaking(this.selfMeter):p?.connected&&this.speaking(p.meter));
      chip.classList.toggle('speaking',!!active);
      let label=chip.querySelector('.voice-person-status');
      let text=muted?'Muted':active?'Speaking':own?'Mic on':p?.failed?'No connection':p?.connected?'Listening':'Connecting';
      if(label&&label.textContent!==text)label.textContent=text;
    }
  }
  render(){
    let bar=this.$('voiceBar'),room=this.getSession(),joined=!!this.id;
    this.show(bar,!!room);
    this.show(this.$('voiceJoin'),!joined);
    this.$('voiceJoin').disabled=this.joining;
    this.$('voiceJoin').textContent=this.joining?'Joining…':'Join voice chat';
    this.show(this.$('voiceMute'),joined);this.$('voiceMute').textContent=this.muted?'Unmute mic':'Mute mic';this.$('voiceMute').setAttribute('aria-pressed',String(this.muted));
    this.show(this.$('voiceLeave'),joined||this.joining);
    this.show(this.$('voiceEnableSound'),joined&&this.playBlocked);
    let fail=joined&&[...this.peers.values()].some(p=>p.failed);
    this.show(this.$('voiceRetry'),!!fail);
    let status=this.note||(joined?(this.members.length<=1?'Connected · waiting for friends':([ ...this.peers.values()].filter(p=>p.connected).length)+' / '+(this.members.length-1)+' peers connected'+(fail?' · network may need a relay':'')):'Optional audio · mic off');
    this.$('voiceStatus').textContent=status;
    let list=this.$('voiceMembers');this.show(list,joined);
    let sig=JSON.stringify(this.members.map(m=>[m.id,m.name,m.id===this.id?this.muted:m.muted]));
    if(list.dataset.signature!==sig){
      list.dataset.signature=sig;list.replaceChildren();
      for(let m of this.members){
        let chip=this.root.createElement('span');chip.className='voice-person';chip.dataset.peer=m.id;
        let dot=this.root.createElement('span');dot.className='voice-dot';dot.setAttribute('aria-hidden','true');
        let name=this.root.createElement('span');name.className='voice-person-name';name.textContent=m.name;
        let state=this.root.createElement('span');state.className='voice-person-status';state.textContent=m.muted?'Muted':'Connecting';
        chip.append(dot,name,state);list.append(chip);
      }
    }
    this.onLayout();
  }
}
globalThis.LewistopiaVoice=LewistopiaVoice;
