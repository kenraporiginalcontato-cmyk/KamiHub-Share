# 🎮 KamiHub — Jogar Junto & Assistir Filmes com Amigos

## [Baixar KamiHub-Instalador.exe para Windows](https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/KamiHub-Instalador.exe)

1. Baixe e abra **KamiHub-Instalador.exe**.
2. Clique em **Instalar KamiHub**. O instalador inclui o programa e o driver dos controles virtuais.
3. Clique em **Abrir KamiHub Agora**.

Quem já usa a versão 0.2.0 ou mais recente pode atualizar pelo próprio KamiHub. Abra **Sistema → Verificar atualização → Atualizar em 1 Clique**. Para a versão 0.1.0, use o instalador acima.

<!-- kamihub-android -->
## [Baixar KamiHub para Android](https://raw.githubusercontent.com/kenraporiginalcontato-cmyk/KamiHub-Share/main/KamiHub-Android.apk)

O KamiHub Android v1.5.7 requer Android 8.0 ou superior. Quem instalou o APK 1.9.1 deve baixar o [APK atual](./KamiHub-Android.apk) e instalar por cima uma vez, sem desinstalar. A numeração do celular voltou à sequência própria e o código interno aumentou. Abra **Celular → Verificar atualização** para consultar o [APK publicado](./ANDROID-VERSION.json). Você decide quando instalar.

Abra **Celular → Editar meus controles** ou **Controle** na sala. Escolha o perfil do console, arraste os botões ou toque em um deles e use **Enviar comando** para remapear. As preferências ficam salvas no seu aparelho.
<!-- /kamihub-android -->

## Novidades do Desktop e Web v1.9.9 e Android v1.5.7

Cole o convite ou digite o código em Entrar em outra sala. Corrigimos falhas que podiam deixar o vídeo oculto ao reconectar, ao voltar à janela ou ao receber um convite atrasado do Cinema.

Abra Sistema e clique em Verificar Atualização. Se houver uma nova versão, escolha Atualizar em 1 Clique quando quiser instalar. O aviso no topo agora leva a esse painel. Atualização e restauração não podem iniciar ao mesmo tempo.

No Link Web, a cortina de privacidade acompanha a transmissão selecionada. No Android 1.5.7, corrigimos a abertura de convites após recarregar a sala e a seleção de perfis de conexão.

## Dicas para usar a sala

**Shift + F8** alterna o laser e **Shift + F9** alterna o desenho. Mova o mouse sem clicar. No Desktop, configure as duas teclas em **Sistema → Atalhos de anotação**. Na captura integrada, ative **Ver no jogo** para usar os atalhos sobre a fonte em foco.

No Android e no Link Web, o convidado continua usando o próprio layout. O host pode ajustar o intervalo de leitura dos dois controles no KamiPlay. Use **Jogar e Transmitir** e autorize o Controle 2 para jogar com um amigo em títulos com multiplayer local.

Nos três clientes, o palco tenta reduzir capturas PNG estáticas grandes antes do envio. O limite da sala continua valendo para o arquivo transmitido.

O host usa núcleos Libretro locais. Confira os instalados em **KamiPlay → Consoles** e veja o [guia de instalação dos componentes](https://github.com/kenraporiginalcontato-cmyk/KamiHub/blob/main/docs/kamihub-desktop/KamiPlay.md). Os jogos, as BIOS e as DLLs dos emuladores ficam no PC do host e não acompanham o instalador. O convidado só precisa da transmissão.

Na primeira abertura, veja as novidades ilustradas. Para consultar uma imagem ou uma dica depois, abra **Sistema → Ver Novidades da Versão**. Escolha um assunto e clique na imagem para ampliar.

## Jogar pelo celular ou PC

O host abre o jogo ou emulador no PC, compartilha a janela e envia o **Link Web** ou o QR Code. No navegador do convidado, abra **Controle** e escolha um perfil como **PS2**, **GameCube**, **Wii**, **Nintendo DS** ou **GBA**. Mova os botões na tela, ajuste o tamanho ou use **Teclado e controle**. Os perfis ficam salvos neste navegador.

Para jogar, o host libera um controle em **Pessoas** e o convidado toca em **Jogar**. O jogo precisa aceitar o controle virtual. Para dois jogadores na mesma partida, escolha um jogo com multijogador local.

**Versão `v1.9.9`** · 21.6 MB · 2026-12-30 15:50 UTC

### Áudio e microfone

No **Link Web**, você entra com o microfone desligado, a menos que marque **Entrar com o microfone ligado**. Durante a partida, toque em **Mic ligado** para mutar ou em **Mic mudo** para voltar a falar. Em **Áudio**, ajuste o jogo e as vozes dos amigos separadamente. **Silenciar tudo que ouço** só afeta a saída de som. Os volumes ficam salvos neste navegador.

No PC, o mudo interrompe sua voz no KamiHub. Se outro aplicativo estiver reproduzindo a conversa no áudio do sistema, compartilhe a janela do jogo e escolha **Apenas o jogo/janela selecionado** na captura de áudio.

### Atividade no Discord

Abra o Discord no PC e vá a **Sistema → Atividade no Discord**. A integração começa **Desligada**. Escolha **Só o modo da sessão** ou **Mostrar jogo ou filme**. O KamiHub usa o jogo da Biblioteca, o mini-game, o vídeo do Watch-Party ou o nome do executável da janela transmitida. Em tela inteira ou para corrigir a sugestão, edite **Título desta sessão** e clique em **Aplicar**.

### Acesso pelo link

O KamiHub volta a enviar as mensagens de conexão que podem se perder. A página do convidado distingue a entrada na sala da chegada do vídeo. Reabra o link após atualizar o programa. Se a conexão direta não funcionar, tente outra rede ou configure um relay TURN em **Sistema** no computador do anfitrião. O serviço de relay não está incluído e as credenciais do host ficam no computador dele.

### Captura integrada em tela cheia

Ao entrar ou sair de um jogo em tela cheia, o KamiHub tenta recuperar o monitor selecionado por até 8 segundos. A imagem pode pausar brevemente. O convidado continua na sessão durante a recuperação. Se a tela continuar indisponível, confira a fonte em **Prévia** ou use o **Modo compatível**.

### Vídeo de jogos

Após atualizar o host, reabra o **Link Web** nos celulares. Em **Sistema → Avançado → Motor de transmissão**, o modo **Nativo Rust** usa uma codificação de vídeo para a sala inteira. Cada convidado ainda consome uma cópia do vídeo no upload do host. O controle segue diretamente para o serviço local. A taxa efetiva depende do perfil, da rede e dos aparelhos.

Abra **Latência** no PC ou toque no indicador de rede do celular para ver o motor, o encoder, a taxa real e os quadros por segundo. O **HID Rust** mostra o tempo de processamento no host (p95), sem contar rede nem exibição no celular.

Se algum convidado ficar sem imagem, escolha **Compatível WebView2** em **Sistema → Avançado**. A troca vale para o próximo compartilhamento integrado. Nesse modo, o perfil **Celular 4G/5G** solicita até 720p60 com limite de 6 Mb/s por jogador.

**Ensaio local da v1.1.0** · Na Radeon com AMD AMF, o host e dois perfis móveis do Chrome compartilharam o mesmo PC. No primeiro ensaio em 720p e 1080p, os clientes decodificaram cerca de **59,7 FPS** e exibiram **55–56 FPS**. A janela de 1080p excedia a área visível do monitor nesse ensaio. Na repetição com toda a cena de 1920×1080 visível, ambos decodificaram 59,76 FPS e exibiram 54,21 e 56,98 FPS. A causa dos descartes na exibição ainda precisa de confirmação. A validação final da exibição será feita em dois celulares físicos.

## Dicas para o host

Em **Sistema → Calibrar meu controle → Automático**, solte os analógicos, gire os dois até as bordas, aperte os gatilhos e solte tudo. A zona morta e o alcance ficam salvos para o dispositivo. Confira o perfil ao trocar de porta XInput.

Em **Prévia**, confira a janela ou tela antes de transmitir. O modo compatível continua disponível. Para criar uma tela extra é preciso ter o driver SudoVDA compatível. A campainha e a aprovação pelo mini-overlay são opcionais.

Na **Biblioteca**, adicione jogos locais ou uma pasta e vincule suas BIOS. A Biblioteca procura capas e screenshots. As campanhas separam os saves. Use a mesma edição do jogo ao transferir uma campanha. Os cartões padrão do PS2 são transferidos por inteiro.

Abra **Latência** com `Ctrl+Shift+O` para ver os dados da conexão WebRTC. O botão **Copiar link do teste de tela** dá acesso ao marcador para filmar as duas telas e ao teste local de GPU no navegador deste PC.

---

## 🎒 Prefere Não Instalar? (Versão Portátil)

Se quiser apenas abrir direto sem instalar nada (ou estiver em um PC sem permissão de Administrador):

👉 **[BAIXAR VERSÃO PORTÁTIL (KamiHub-Desktop.exe — 25.3 MB)](https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/KamiHub-Desktop.exe)**

*(Para hospedar controles virtuais dos seus amigos no modo portátil, também incluímos o driver oficial em [Drivers/ViGEmBus_1.22.0_Setup.exe](https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/Drivers/ViGEmBus_1.22.0_Setup.exe).)*

---

## 🌐 Entrar pelo Navegador (Sem Instalar Nada)

Está no celular, tablet ou em um PC sem o KamiHub instalado? Peça para quem criou a sala clicar em **"Link Web"** no KamiHub Desktop e abrir o link `#CODIGO` direto no navegador:

- ✅ **Zero instalação:** vídeo, áudio, chat e controle virtual direto no navegador.
- 🔒 **Criptografia `KH02` ponta a ponta:** o código fica apenas no fragmento `#CODIGO` da URL e toda a sinalização trafega cifrada com `ChaCha20-Poly1305` + `BLAKE3`.

---

## 🕹️ Dicas Rápidas

- **Auto-detector de controle:** plugue seu controle e aperte qualquer botão (A / X) — o KamiHub avisa na tela na hora.
- **Testar seu controle:** clique em **🟢 Testar** (na aba Pessoas) e depois em **⚡ Testar Controle Virtual** para ver o controle 16-bit acendendo ao vivo.
- **Segurança total:** quem entra começa **só assistindo**. Você escolhe quem pode usar Mouse, Teclado ou Controle (1 a 4), e pode cortar tudo instantaneamente apertando **F12**.

---

## 🔒 Integridade dos Arquivos (SHA-256)

Confira os hashes verificáveis em [SHA256SUMS.txt](./SHA256SUMS.txt) e [VERSION.json](./VERSION.json).

Código-fonte completo: [github.com/kenraporiginalcontato-cmyk/KamiHub](https://github.com/kenraporiginalcontato-cmyk/KamiHub)
