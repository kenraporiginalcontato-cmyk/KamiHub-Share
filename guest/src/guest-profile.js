// Preferências locais e arquivos baixados por gesto do convidado.
// Mostra a mesma impressão digital nas duas pontas. A conferência usa o
// original exibido na exportação, não um segundo valor dentro do arquivo.
function fingerprint(checkedJson) {
  const tail = /"sha256":"([a-f0-9]{64})"}$/.exec(checkedJson);
  if (!tail) throw Error('Código de conferência indisponível.');
  return tail[1].slice(0,16).toUpperCase().match(/.{4}/g).join(' ');
}

function node(parent, type, id, label = '') {
  const element = document.createElement(type);
  if (id) element.id = id;
  if (type === 'button') {
    element.type = 'button';
    element.className = 'guest-btn guest-btn-sm';
  }
  element.textContent = label;
  parent.append(element);
  return element;
}

export async function downloadGuestBlob(blob, name, android) {
  if (android) return android.saveFile(blob, name);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  return 'Download solicitado ao navegador.';
}

export function saveCanvas(canvas, name, android) {
  const slug = name.replace(/\.png$/i,'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9_-]/gi,'-').slice(0,96);
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (!blob || blob.type !== 'image/png') return reject(Error('Não consegui gerar o PNG.'));
    resolve(downloadGuestBlob(blob,slug+'.png',android));
  },'image/png'));
}

export function mountGuestProfile({name, avatar, android, inRoom, leave, pause}) {
  const dialog = node(document.body,'dialog','profile-dialog');
  dialog.className = 'guest-files';
  dialog.setAttribute('aria-labelledby','profile-title');
  const header = node(dialog,'header');
  node(header,'h2','profile-title','Meu perfil');
  const close = node(header,'button',null,'Fechar');
  node(dialog,'p',null,'Leve suas Kami Coins, pelúcias, roupas, mascote, controles e preferências para outro aparelho.');
  const actions = node(dialog,'div');
  actions.className = 'gf-buttons';
  const out = node(actions,'button','profile-export','Exportar backup do perfil');
  const pick = node(actions,'button','profile-import','Importar backup do perfil');
  const input = node(dialog,'input','profile-file');
  input.type = 'file';
  input.accept = 'application/json';
  input.hidden = true;
  const preview = node(dialog,'section','profile-preview');
  const status = node(dialog,'p','profile-status');
  status.setAttribute('role','status');
  node(dialog,'small',null,'Guarde o arquivo em local privado. O backup não inclui chaves, códigos da sala nem bilhetes.');
  const load = () => import('./profile-backup.js?v=161');
  let revision = 0;
  const show = message => { status.textContent = message; };
  function clear() {
    revision++;
    preview.replaceChildren();
    preview.hidden = true;
    input.value = '';
    out.disabled = pick.disabled = false;
    show('');
  }
  function open() {
    clear();
    dialog.showModal();
    pause();
  }
  close.onclick = () => dialog.close();
  dialog.onclose = () => { clear(); pause(); };
  document.getElementById('guest-profile-btn').onclick = open;
  out.onclick = async () => {
    clear();
    const session = revision;
    out.disabled = pick.disabled = true;
    show('Preparando seu perfil…');
    try {
      const {exportProfileBackup} = await load();
      const raw = await exportProfileBackup({name:name.value, avatar:avatar.value});
      if (session !== revision) return;
      const data = new Blob([raw],{type:'application/json'});
      const message = await downloadGuestBlob(data,'KamiHub-'+Date.now()+'.kamihub-profile.json',android);
      if (session === revision) {
        show(message);
        if (!message.includes('cancelado')) {
          node(status,'strong',null,'Confira no destino · '+fingerprint(raw));
        }
      }
    } catch (error) {
      if (session === revision) show(error.message || 'Não consegui gerar o backup.');
    } finally {
      if (session === revision) out.disabled = pick.disabled = false;
    }
  };
  pick.onclick = () => {
    clear();
    if (!inRoom()) return input.click();
    preview.hidden = false;
    node(preview,'p',null,'Saia da sala antes de substituir o perfil deste aparelho.');
    node(preview,'button',null,'Sair e escolher arquivo').onclick = () => {
      leave();
      clear();
      input.click();
    };
  };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    clear();
    const session = revision;
    out.disabled = pick.disabled = true;
    show('Conferindo o arquivo…');
    try {
      const {MAX_PROFILE_BYTES,previewProfileBackup,applyProfileBackup} = await load();
      if (!file.size || file.size > MAX_PROFILE_BYTES || !/\.json$/i.test(file.name)) {
        throw Error('Escolha um backup JSON de até 2 MB.');
      }
      const raw = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const p = await previewProfileBackup(raw);
      if (session !== revision || inRoom()) return;
      show('');
      preview.hidden = false;
      node(preview,'strong',null,p.name+' · '+new Date(p.createdAt).toLocaleDateString('pt-BR'));
      node(preview,'p',null,'Compare com o código exibido na exportação.');
      node(preview,'strong',null,fingerprint(raw));
      const info = node(preview,'dl');
      for (const [label,value] of [['Kami Coins',p.coins],['Memórias',p.memories],
        ['Itens',p.owned],['Layouts',p.layouts],['Mascote',p.pet]]) {
        node(info,'dt',null,label);
        node(info,'dd',null,String(value));
      }
      node(preview,'p',null,'O perfil e o saldo atuais serão substituídos. Os saldos não serão somados. Importe somente um arquivo de sua confiança.');
      const apply = node(preview,'button','profile-confirm','Substituir meu perfil');
      apply.classList.add('guest-btn-primary');
      apply.onclick = () => {
        if (session !== revision || inRoom()) return;
        apply.disabled = true;
        try {
          applyProfileBackup(p,{confirmed:true});
          location.reload();
        } catch (error) {
          clear();
          show(error.message);
        }
      };
      apply.focus();
    } catch (error) {
      if (session === revision) show(error instanceof TypeError ? 'Arquivo inválido. Use o JSON original.' : error.message);
    } finally {
      if (session === revision) out.disabled = pick.disabled = false;
    }
  };
  return {open, dialog};
}
