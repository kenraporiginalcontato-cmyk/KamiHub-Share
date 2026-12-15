// A ordem é parte do formato de backup c1. Só acrescentar IDs no fim.
export const CLIMATES = Object.freeze([
  ['ramen', 'Beco do Lámen 23h', 'Chuva de neon, lanternas e caldo fumegante.', '#071d29', '#ffb260', '#69e2e1'],
  ['locadora', 'Locadora Anos 90', 'Poeira no projetor e fitas para rebobinar.', '#101630', '#ffda57', '#ff9095'],
  ['expresso', 'Expresso da Meia-Noite', 'Veludo, latão e gotas na janela do vagão.', '#0c201d', '#f2bf71', '#9ee0bd'],
  ['abissal', 'Estação Abissal', 'Jardins de coral sob uma chuva de bolhas.', '#041930', '#55f6f2', '#ffb080'],
  ['astral', 'Observatório Astral', 'Constelações, velas e mapas de outros mundos.', '#171330', '#f4cf85', '#cba9ff'],
  ['yozakura', 'Yozakura', 'Templo das Cerejeiras Noturnas sob a lua cheia.', '#1c1634', '#ff9fb7', '#c9c0ff'],
  ['estufa', 'Estufa dos Vaga-lumes', 'Samambaias e pequenos sóis entre as folhas.', '#071f20', '#ffcf6a', '#77f0ac'],
  ['canyon', 'Acampamento no Cânion', 'Fagulhas da fogueira sob estrelas cadentes.', '#211430', '#ff9964', '#98ccff'],
  ['cafe', 'Café de Outono', 'Folhas ao vento e vinil na vitrola.', '#251414', '#ffbe76', '#ffe5bf'],
  ['gamer', 'Quarto Gamer 1999', 'Brilho de tubo, lava e mais uma partida.', '#111b32', '#77f7b6', '#cab4ff'],
  ['natal-classico', 'Natal Clássico', 'Luzes de Natal, pinheiros e neve macia.', '#0e1636', '#ffd35e', '#86e9ff'],
  ['terror', 'Sexta de Terror', 'Uma noite de tempestade em vermelho e osso.', '#1d090f', '#ff777c', '#ffdfba'],
].map(([id, title, description, bg, accent, light]) => Object.freeze({ id, title, description, bg, accent, light })));

const byId = new Map(CLIMATES.map(scene => [scene.id, scene]));
const DEFAULT_WEEK = ['cafe', 'ramen', 'abissal', 'estufa', 'gamer', 'locadora', 'natal-classico'];
const intensities = ['full', 'subtle', 'clean'];
export const climateById = id => byId.get(id);
export function climateAsset(id, layer) {
  if (!byId.has(id) || !['card', 'scene', 'top', 'left', 'right'].includes(layer)) throw new RangeError('Camada de clima inválida.');
  const url = new URL('../assets/climas/' + id + '/' + layer + '.png', import.meta.url);
  // No daemon os módulos têm o alias /web-guest/src, mas imagens ficam sob /guest.
  if (url.pathname.startsWith('/web-guest/assets/') && globalThis.document?.getElementById('stage-container')) {
    url.pathname = url.pathname.replace('/web-guest/', '/guest/');
  }
  return url.href;
}

export function climateSettings(values = {}, day = new Date().getDay()) {
  const mode = values.mode === 'fixed' ? 'fixed' : 'weekly';
  const fixed = byId.has(values.fixed) ? values.fixed : 'ramen';
  const intensity = intensities.includes(values.intensity) ? values.intensity : 'full';
  const week = DEFAULT_WEEK.map((fallback, index) => byId.has(values.week?.[index]) ? values.week[index] : fallback);
  const fridayHorror = values.fridayHorror !== false;
  const active = mode === 'fixed' ? fixed : fridayHorror && day === 5 ? 'terror' : week[day];
  return { mode, fixed, week, fridayHorror, intensity, active };
}

// O perfil nativo limita theme_override a 32 caracteres ASCII. Um único valor
// atômico mantém a agenda e a intensidade juntas no perfil e nos backups antigos.
const code = id => CLIMATES.findIndex(scene => scene.id === id).toString(16);
const unpack = hex => CLIMATES[parseInt(hex, 16)].id;
export function encodeClimate(input) {
  const {mode, fixed, week, fridayHorror, intensity} = climateSettings(input);
  return ['c1', mode[0], code(fixed), week.map(code).join(''), Number(fridayHorror), intensity[0]].join(':');
}
export function decodeClimate(token, day) {
  if (typeof token !== 'string' || !/^c1:[fw]:[0-9ab]:[0-9ab]{7}:[01]:[fsc]$/.test(token)) return null;
  const [,m,f,w,h,i] = token.split(':');
  return climateSettings({ mode:m === 'f' ? 'fixed' : 'weekly', fixed:unpack(f), week:[...w].map(unpack),
    fridayHorror:h === '1', intensity:intensities.find(v => v[0] === i) }, day);
}
