// A identidade visual pertence à resposta autenticada, nunca ao nome exibido.
const expressions = new Set(['normal', 'pensando', 'feliz', 'terror']);

export function createKamiPortrait(size = 16, expression = 'normal') {
  const sprite = document.createElement('span');
  sprite.className = 'kami-portrait';
  sprite.dataset.size = size === 32 || size === 64 ? String(size) : '16';
  sprite.dataset.expression = expressions.has(expression) ? expression : 'normal';
  sprite.setAttribute('aria-hidden', 'true');
  return sprite;
}

// Durante o streaming, remova apenas os marcadores simples já completos.
// A mensagem final recebe a formatação rica do chat depois da confirmação.
function liveText(text) {
  return text.replace(/\*\*([^*\n]+)\*\*|\*([^*\n\s][^*\n]*)\*/g,
    (_, bold, italic) => bold || italic);
}

export function renderKamiTyping(element, active, partialText) {
  if (!element) return;
  if (!active) {
    element.replaceChildren();
    return;
  }
  const partial = typeof partialText === 'string' ? partialText : '';
  let content = element.querySelector('.kami-progress');
  if (!content) {
    content = document.createElement('span');
    content.className = 'kami-progress';
    // O log definitivo já anuncia a resposta. Não narrar cada fragmento.
    content.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'kami-progress-label';
    label.textContent = 'Kami está escrevendo…';
    const speaker = document.createElement('span');
    speaker.className = 'kami-progress-speaker';
    speaker.append(createKamiPortrait(16, 'pensando'), label);
    element.replaceChildren(speaker, content);
  }
  const next = liveText(partial);
  if (content.textContent === next) return;
  const follow = content.scrollHeight - content.scrollTop - content.clientHeight <= 8;
  content.textContent = next;
  if (follow) content.scrollTop = content.scrollHeight;
}
