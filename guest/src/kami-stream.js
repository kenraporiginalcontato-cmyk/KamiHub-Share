// A sala recebe só os deltas públicos no canal ordenado já autenticado.
// Um pacote de início, fim ou troca de modelo invalida o rascunho anterior.
export function applyKamiDelta(previous, msg) {
  if (!msg.active || typeof msg.delta !== 'string') return '';
  const next = (previous || '') + msg.delta;
  return next.length <= 16000 ? next : '';
}

// Aceita o JSON de instalações anteriores e o SSE privado do daemon.
// Os cartões, a memória e o histórico só são atualizados pelo evento final.
export async function readKamiReply(res, update) {
  if (!/^text\/event-stream\b/i.test(res.headers?.get?.('content-type') || '')) return res.json();
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '', total = 0, text = '';
  try {
    for (;;) {
      const packet = await reader.read();
      if (packet.done) throw new Error('O fluxo terminou sem a resposta final.');
      total += packet.value.byteLength;
      if (total > 1024 * 1024) throw new Error('Fluxo de resposta muito grande.');
      pending += decoder.decode(packet.value, { stream: true });
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const event = pending.slice(0, boundary.index);
        pending = pending.slice(boundary.index + boundary[0].length);
        const data = event.split(/\r?\n/).filter(s => s.startsWith('data:'))
          .map(s => s.slice(5).trimStart()).join('\n');
        if (!data) continue;
        const msg = JSON.parse(data);
        if (msg.error) throw new Error('Resposta interrompida.');
        if (msg.done && typeof msg.done.text === 'string') return msg.done;
        if (msg.reset === true) {
          text = '';
        } else if (typeof msg.delta === 'string' && msg.delta.length > 0) {
          text += msg.delta;
        } else {
          throw new Error('Evento inesperado.');
        }
        if (text.length > 16000) throw new Error('Resposta longa demais.');
        update(text);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

