// Separate, unordered channel on the existing peer connection. Both peers
// opt in. Traffic only starts after the host echoes the current ACL epoch.
const channels = new WeakMap();
function channel(pc) {
  let dc = channels.get(pc);
  if (!dc || dc.readyState === 'closed') {
    dc = pc.createDataChannel('kami-motion-v2', {
      negotiated:true, id:118, ordered:false, maxRetransmits:0,
    });
    channels.set(pc,dc);
  }
  return dc;
}

// KWM button order is A, B, 1, 2, -, +, Home, directions, recenter, C, Z.
// Guest layout actions use XInput bits, including custom remaps. Translate
// their Wii destinations only for DSU, leaving normal pad traffic untouched.
const standard = [0x1000,0x2000,0x4000,0x8000,32,16,0,1,2,4,8,0,256,512];
const remote = [0x8000,0x4000,0x1000,0x2000,32,16,128,1,2,4,8,0,0,0];
const nunchuk = [0x2000,0x1000,16,32,256,512,128,1,2,4,8,0,0x8000,0x4000];
export function padFrame(encoded, pad) {
  const b = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  if (b.length!==65 || b[0]!==75 || b[1]!==87 || b[2]!==77 || b[3]!==50) return null;
  if (pad) {
    const view=new DataView(b.buffer);
    let keys=view.getUint16(32,true);
    const buttons=pad.layout==='nunchuk'?nunchuk:pad.layout==='wiimote'?remote:standard;
    if(buttons===nunchuk) b[64]=3;
    buttons.forEach((mask,i)=>{ if (pad.buttons & mask) keys |= 1<<i; });
    view.setUint16(32,keys,true);
    for(const [key,offset] of [['lx',60],['ly',61],['rx',34],['ry',35]]) {
      view.setInt8(offset,Math.max(-127,Math.min(127,Math.round((pad[key]||0)/258))));
    }
    b[62]=pad.lt;
    b[63]=pad.rt;
  }
  return b;
}

export function attachRoomMotion({getClient, bridge, dom, motionPad, toast, startButton, close}) {
  let session;
  const tools=document.createElement('div');
  tools.id='room-motion-tools';
  tools.hidden=true;
  const label=document.createElement('span');
  tools.append(label);
  for (const [action,text] of [['calibrate','Calibrar'],['center','Centro'],['racket','Raquete'],['off','Sair']]) {
    const key=document.createElement('button');
    key.type='button';
    key.textContent=text;
    key.onclick=()=>{
      if(action==='off') stop();
      else {
        if (action==='calibrate') label.textContent='Apoie por 2 s';
        bridge.ui('gyro|'+action);
      }
    };
    tools.append(key);
  }
  dom.stageWrap.append(tools);
  function stop(reason) {
    if(!session) return;
    const {dc,timer}=session;
    session=null;
    document.querySelector('#pad-motion')?.setAttribute('aria-pressed','false');
    clearInterval(timer);
    dc.onmessage=null;
    tools.hidden=true;
    bridge.ui('gyro|off');
    if(reason) toast(reason);
  }
  function valid() {
    const c=getClient(), s=session;
    return s && !document.hidden && c && c.padGrant===s.grant && c.roomOwnerPeerId===s.grant.peerId &&
      dom.stage.classList.contains('pad-playing') &&
      c.peers.get(s.grant.peerId)?.pc===s.pc && (s.dc.readyState==='open' ||
        (!s.nonce && s.dc.readyState==='connecting')) && !s.peer.closed &&
      !s.peer.curtain && !s.peer.interrupted && !s.peer.streamStopped;
  }
  startButton.onclick=()=>{
    if(session) return stop();
    if(!dom.stage.classList.contains('pad-playing')) {
      close();
      toast('Ative o controle por toque. Durante o jogo, toque em Giro na barra superior.');
      return;
    }
    const c=getClient(), grant=c?.padGrant;
    const peer=grant && c.peers.get(grant.peerId);
    if(!peer || !grant.epoch || grant.role || ![1,2].includes(grant.slot)) {
      toast('Peça ao host o Controle 1 ou 2 e ative o controle por toque.');
      return;
    }
    let dc;
    try { dc=channel(peer.pc); } catch {toast('Canal de movimento indisponível.');return;}
    close();
    document.querySelector('#pad-motion')?.setAttribute('aria-pressed','true');
    label.textContent='Aguardando P'+grant.slot;
    tools.hidden=false;
    const s=session={pc:peer.pc,peer,dc,grant,seen:performance.now(),nonce:''};
    dc.onmessage=e=>{
      if (!valid() || typeof e.data!=='string') return;
      const [type,epoch,nonce]=e.data.split('|');
      if (type!=='KM2' || Number(epoch)!==grant.epoch || !/^[0-9a-f]{16}$/.test(nonce)) return;
      s.seen=performance.now();
      if(!s.nonce) {
        label.textContent='Apoie por 2 s';
        if(!bridge.ui('gyro|on')) return stop('Não consegui ligar o giroscópio.');
      }
      s.nonce=nonce;
    };
    s.timer=setInterval(()=>{
      if(!valid() || performance.now()-s.seen>(s.nonce?2200:12000)) {
        stop('Movimento desligado. Confira o controle e a conexão em Biblioteca → Movimento no PC.');
      }
    },500);
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  return value=>{
    if(!session) return;
    if(value==='stop') return stop();
    if(value==='error') return stop('Ative o controle por toque na sala e confira os sensores.');
    if(value==='ready') { label.textContent='● P'+session.grant.slot; return; }
    if(!valid() || !session.nonce || session.dc.bufferedAmount>512) return;
    const bytes=padFrame(value,motionPad?.());
    if(bytes) {
      try {session.dc.send(session.nonce+'|'+btoa(String.fromCharCode(...bytes)));}
      catch {stop();}
    }
  };
}
