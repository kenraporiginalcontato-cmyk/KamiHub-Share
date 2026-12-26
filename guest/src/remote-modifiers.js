// Só solte modificadores enviados por este cliente. AltGr pode manter Ctrl e Alt.
const flags = new Map([[0x38, 'altKey'], [0x1d, 'ctrlKey'], [0x2a, 'shiftKey'], [0x36, 'shiftKey'],
  [0x5b, 'metaKey'], [0x5c, 'metaKey']]);

export function staleModifier(scan, event) {
  const flag = flags.get(scan);
  if (!flag || event[flag] !== false) return false;
  return !((scan === 0x38 || scan === 0x1d) && event.getModifierState?.('AltGraph'));
}
