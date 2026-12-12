# 🎮 KamiHub — Jogar Junto & Assistir Filmes com Amigos

**Versão atual:** `v0.9.0` *(atualizado em 2026-12-12 04:17 UTC)*

## Já tem o KamiHub?

A partir da v0.2.0, o programa procura atualizações ao abrir. Na seção **Atualização Rápida & Rede P2P / Relay**, clique em **Verificar Atualização** e em **Atualizar em 1 Clique**. O programa baixa e confere o arquivo e reinicia com o mesmo perfil. A v0.1.0 exige o instalador uma vez.

Em **Sistema → Calibrar meu controle → Automático**, solte os analógicos, gire os dois até as bordas, aperte os gatilhos e solte tudo. A zona morta e o alcance ficam salvos para o dispositivo. Confira o perfil ao trocar de porta XInput.

Em **Prévia**, confira a janela ou tela antes de transmitir. O modo compatível continua disponível. Para criar uma tela extra é preciso ter o driver SudoVDA compatível. A campainha e a aprovação pelo mini-overlay são opcionais.

Na **Biblioteca**, o host escolhe seu PSXVV.exe ou pcsx2-qt.exe e adiciona jogos locais. Emuladores, jogos e BIOS são fornecidos pelo host. Para continuar em outro PC, salve dentro do jogo, feche o emulador e exporte o progresso. O novo host importa o arquivo .kamisave na mesma versão do jogo. Os cartões padrão do PS2 são transferidos por inteiro.

Abra **Latência** com `Ctrl+Shift+O` para ver os dados da conexão WebRTC. O botão **Copiar link do teste de tela** dá acesso ao marcador para filmar as duas telas e ao teste local de GPU no navegador deste PC.

---

## ⬇️ Download em 1 Clique (Recomendado)

👉 **[BAIXAR INSTALADOR DO KAMIHUB (KamiHub-Instalador.exe — 18.6 MB)](https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/KamiHub-Instalador.exe)**

*(Não precisa saber usar Git nem baixar o repositório inteiro — basta clicar no link acima!)*

---

## 🚀 Como Instalar (30 segundos)

1. Clique no link acima para baixar **KamiHub-Instalador.exe** e abra o arquivo.
2. **Se o Windows mostrar a tela azul *"O Windows protegeu o computador"* (SmartScreen):**
   - Clique em **"Mais informações"**
   - Depois clique em **"Executar assim mesmo"**
   *(Isso aparece apenas porque o KamiHub é um projeto independente sem certificado pago da Microsoft.)*
3. Clique em **"Instalar KamiHub"** *(se você já tiver o KamiHub instalado, ele detecta a pasta automaticamente e mostra **"Atualizar KamiHub"** para atualizar só o aplicativo sem reinstalar drivers!)*.
4. O instalador configura **tudo automaticamente**:
   - ✅ **KamiHub Desktop** (salas online cifradas, vídeo 4K/60fps, áudio estéreo 510 kbps + mixer 300% sem eco)
   - ✅ **P2P Direto Primeiro** (menor latência possível; Relay só é usado se o P2P for bloqueado)
   - ✅ **Driver ViGEmBus** (para controles de Xbox/PlayStation funcionarem nos jogos do amigo!)
   - ✅ **Microsoft Edge WebView2** (instalado automaticamente só se faltar no seu Windows)
   - ✅ **Atalho na Área de Trabalho e Menu Iniciar** + desinstalador oficial no Windows
5. Clique em **"Abrir KamiHub Agora"**: cada PC agora gera seu próprio **código único de 6 letras** — basta digitar o código do amigo à esquerda e clicar em **Entrar**!

---

## 🎒 Prefere Não Instalar? (Versão Portátil)

Se quiser apenas abrir direto sem instalar nada (ou estiver em um PC sem permissão de Administrador):

👉 **[BAIXAR VERSÃO PORTÁTIL (KamiHub-Desktop.exe — 10.3 MB)](https://github.com/kenraporiginalcontato-cmyk/KamiHub-Share/raw/main/KamiHub-Desktop.exe)**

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
