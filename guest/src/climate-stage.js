import { climateAsset, climateById } from './climates.js?v=151';

// Paleta comum ao aplicativo e à página do convidado. Uma base escura mantida
// entre os doze cenários permite usar a cor de luz até em textos pequenos.
function palette({ bg, accent, light }) {
  const mix = (a, b, weight) => 'color-mix(in srgb, ' + a + ' ' + weight + '%, ' + b + ')';
  return {
    '--noite': bg, '--noite-listras': mix(bg, light, 96),
    '--painel': mix(bg, light, 93), '--painel-claro': mix(bg, light, 86),
    '--borda': mix(bg, light, 66), '--contorno': mix(bg, '#03030c', 35),
    '--ouro': accent, '--ouro-escuro': mix(accent, bg, 62), '--sobre-ouro': '#120c18',
    '--destaque-texto': accent, '--ciano': light, '--ponto-dia': light,
    '--luz-amarela': mix(accent, '#fffce8', 64), '--luz-azul': light,
    '--texto': mix('#ffffff', light, 87), '--branco': mix('#ffffff', accent, 90),
    '--ceu-topo': mix(bg, '#00000a', 52), '--ceu-base': bg,
    '--overlay': mix(bg, 'transparent', 90),
  };
}

// Posição em função do tempo de atividade. Sem listas crescentes, imagens
// externas por partícula ou leituras do layout no laço de desenho.
export function paintWeather(ctx, scene, t, subtle) {
  const { id, light, accent } = scene;
  const count = subtle ? 11 : id === 'ramen' || id === 'terror' ? 72 : 35;
  ctx.clearRect(0, 0, 320, 180);
  function dot(x, y, color, alpha = 1, w = 1, h = 1) {
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }
  for (let i = 0; i < count; i++) {
    const seed = i * 137.508 + 8;
    const speed = 1 + i % 5 * .23;
    const phase = t * speed + i;
    const x = seed % 320;
    const y = seed * 1.83 % 180;
    const glow = .56 + .41 * Math.sin(phase);
    const drift = 7 * Math.sin(phase * .6);
    const rising = 180 - (y + phase * 5) % 180;
    switch (id) {
      case 'ramen':
      case 'terror': {
        const height = (y + phase * 80) % 183;
        const dx = (x + 40 - height * .2) % 320;
        const tint = id === 'terror' ? accent : light;
        dot(dx, height, tint, .42, 1, 3);
        dot(dx + 1, height - 2, tint, .24, 1, 2);
        if (height > 161) dot(dx - 1, 165 + (i % 12), accent, glow, 3, 1);
        break;
      }
      case 'expresso': {
        const drop = (y + t * 2 * speed + 32 * Math.max(0, Math.sin(phase * .21))) % 167;
        dot(x, drop, '#deffff', .28, 1, 3);
        dot(x + 1, drop + 2, light, .55);
        break;
      }
      case 'abissal':
        dot(x + drift, rising, light, .62);
        if (i % 3 === 0) {
          dot(x + drift - 1, rising + 1, light, .35, 1, 2);
          dot(x + drift + 2, rising + 1, light, .44, 1, 2);
          dot(x + drift, rising + 3, light, .3, 2, 1);
        }
        break;
      case 'astral':
        dot(x, y, '#fff8e0', glow);
        if (glow > .87) {
          dot(x - 1, y, accent, .46, 3, 1);
          dot(x, y - 1, light, .56, 1, 3);
        }
        break;
      case 'cafe':
      case 'yozakura': {
        const leaf = id === 'cafe';
        const u = (x + phase * 5 + drift) % 320;
        const v = (y + phase * 7 + 3 * Math.cos(phase)) % 180;
        dot(u, v, accent, .86, leaf ? 3 : 2, 1);
        dot(u + Math.sign(drift), v + 1, leaf ? '#e16d39' : '#ffdde7', .88, 2);
        if (!leaf && i % 9 === 0) dot(x - drift, y, '#fff990', glow);
        break;
      }
      case 'estufa':
        dot(x + drift - 1, y + Math.cos(phase) * 4 - 1, accent, glow * .23, 3, 3);
        dot(x + drift, y + Math.cos(phase) * 4, '#ffff8f', glow);
        break;
      case 'canyon': {
        const v = (y + phase * 10) % 90;
        dot(x + drift, 180 - v, i % 3 ? accent : '#ffd988', glow * (1 - v / 90), 1, 2);
        const flight = t % 13;
        if (flight < .7 && i < 7) dot(300 - flight * 92 + i * 2, 11 + flight * 46 - i, light, (7-i)/7, 2);
        break;
      }
      case 'natal-classico':
        dot(x + drift, 180 - rising, '#f5fbff', .81, i % 4 ? 1 : 2, i % 4 ? 1 : 2);
        break;
      case 'locadora':
        dot(x + drift, rising, i % 3 ? '#ffe68c' : '#ffb367', glow * .78);
        break;
      case 'gamer':
        dot(x + drift * .4, y + Math.cos(phase) * 3, i % 2 ? light : '#ffe6a5', glow * .56);
        break;
    }
  }
  ctx.globalAlpha = 1;
}

export function createClimateStage() {
  const root = document.documentElement;
  const deck = document.createElement('div');
  deck.className = 'climate-deck';
  deck.setAttribute('aria-hidden', 'true');
  const layers = {scene:deck};
  const canvas = document.createElement('canvas');
  canvas.className = 'climate-particles';
  canvas.width = 320;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  deck.append(canvas);
  for (const part of ['top', 'left', 'right']) {
    const strip = document.createElement('div');
    strip.className = 'climate-strip climate-' + part;
    layers[part] = strip;
    deck.append(strip);
  }
  let current, intensity, timer, previousPalette = {};
  function tick() {
    paintWeather(ctx, current, performance.now() / 1000, intensity === 'subtle');
    timer = setTimeout(tick, intensity === 'subtle' ? 125 : 50);
  }
  return function sync({ id, parent, level, paused, still }) {
    const next = climateById(id);
    if (next !== current) {
      for (const key of Object.keys(previousPalette)) root.style.removeProperty(key);
      previousPalette = next ? palette(next) : {};
      for (const [key, value] of Object.entries(previousPalette)) root.style.setProperty(key, value);
      if (next) {
        root.dataset.diorama = id;
        for (const [part, node] of Object.entries(layers)) {
          node.style.backgroundImage = 'url("' + climateAsset(id, part) + '")';
        }
      } else delete root.dataset.diorama;
      current = next;
    }
    intensity = level;
    if (root.dataset.decoration !== level) root.dataset.decoration = level;
    // Retirar a árvore cancela inclusive as animações CSS sem depender do compositor.
    const visible = current && parent && !paused && level !== 'clean';
    if (!visible) deck.remove();
    else if (deck.parentNode !== parent) parent.append(deck);
    if (visible && !still && ctx) {
      if (timer === undefined) tick();
    } else if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };
}

// Uma única troca na meia-noite local, inclusive ao voltar da suspensão.
export function weeklyClock(refresh) {
  let alarm;
  return enabled => {
    if (!enabled || document.hidden) {
      clearTimeout(alarm);
      alarm = undefined;
    } else if (alarm === undefined) {
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 50);
      alarm = setTimeout(() => { alarm = undefined; refresh(); }, Math.max(1, midnight - Date.now()));
    }
  };
}

// Só observar os painéis de jogo. A sala cria e remove o diálogo de festa
// dinamicamente, por isso a observação do body se limita aos filhos diretos.
export function watchGames(onChange) {
  const modal = '#kami-games-dialog, #library-dialog, .party-dialog';
  const mini = document.getElementById('minigames-panel');
  function check() {
    onChange(Boolean((mini && !mini.classList.contains('hidden')) ||
      document.querySelector(':is(' + modal + ')[open]')));
  }
  const controls = new MutationObserver(check);
  const bind = () => {
    controls.disconnect();
    for (const node of document.querySelectorAll(modal)) controls.observe(node, { attributeFilter:['open'] });
    if (mini) controls.observe(mini, { attributeFilter:['class'] });
    check();
  };
  bind();
  new MutationObserver(records => {
    if (records.some(change => [...change.addedNodes, ...change.removedNodes]
      .some(node => node.matches?.(modal)))) bind();
  }).observe(document.body, {childList:true});
}


// Um único estado para clima, palco e mascote. pause/emptied podem chegar depois
// de a Watch-Party ter trocado o elemento e não alcançarem mais o document.
export function watchVideo(onChange) {
  let tracked=[],active=false;
  const parents=new MutationObserver(()=>{
    if(tracked.some(v=>!v.isConnected))sync();
  });
  function sync() {
    const next=Array.from(document.querySelectorAll('video')).filter(v=>
      !v.paused&&!v.ended&&!v.error&&(v.srcObject||v.currentSrc));
    if(next.length===tracked.length&&next.every((v,i)=>v===tracked[i]))return;
    parents.disconnect();
    tracked=next;
    for(const v of tracked) {
      // Só a lista de filhos diretos. Nenhum observador de estilos, legendas
      // ou alterações internas da HUD enquanto o vídeo toca.
      for(let p=v.parentElement;p&&p!==document.documentElement;p=p.parentElement)
        parents.observe(p,{childList:true});
    }
    if(Boolean(next.length)!==active){
      active=!active;
      onChange(active);
    }
  }
  for(const type of ['play','playing','pause','emptied','ended','error']){
    document.addEventListener(type,e=>{if(e.target instanceof HTMLVideoElement)sync()},true);
  }
  sync();
}
