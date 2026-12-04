# StockTracker no telemóvel (APK Android) — desenho

Data: 2026-12-04 · Estado: aprovado (desenho e esboços do telemóvel)

## Intenção

O Orlando quer ver e gerir a carteira em qualquer lado, sem depender de um computador nem de abrir um site. A StockTracker passa a correr no Raspberry Pi (base de dados no cartão SD) e é usada por dois caminhos que falam com o mesmo servidor:

- o browser, num computador;
- uma app Android (APK) no telemóvel.

O telemóvel nunca acede à base de dados diretamente: fala com o servidor da app no Pi, tal como o browser.

## Objetivos

- Uma única conta e uma única carteira: só o Orlando usa a app.
- Acesso fechado: nada fica visível na internet pública.
- Funcionar em casa e fora de casa.
- Um APK instalável no Android, com ícone próprio, que abre a StockTracker em ecrã inteiro.
- O APK é gerado sem instalar o Android Studio no computador.

## Fora do âmbito (por agora)

- Várias contas ou várias carteiras.
- Endereço público, domínio próprio e página de login.
- App para iPhone.
- Funcionar sem ligação ao Pi (modo offline).

## O que tornaria isto um falhanço, mesmo a funcionar

- A carteira ficar acessível a quem não seja o Orlando.
- Ter de reconstruir ou reinstalar o APK sempre que a app muda no Pi.
- Ficar com dados diferentes no telemóvel e no computador (tem de haver uma única fonte: a base de dados no Pi).

## Restrições

- Raspberry Pi 2 Model B: 1 GB de RAM, ARMv7. O sistema e a app ficam no cartão SD de 16 GB.
- A app já tem um instalador para o Pi (`deploy/instalar-pi.sh`) e um serviço systemd que só escuta em `127.0.0.1:8080`, de propósito.
- O Tailscale já está instalado no Pi, no computador Ubuntu e no telemóvel.
- O repositório no GitHub é público. Nada secreto pode ficar no código nem dentro do APK.
- A app é feita de páginas web (HTML/JS) servidas por `server.py`. As páginas usam `alert()`/`confirm()` nativos, o separador Transações tem um campo para escolher ficheiros (importar extratos) e a Análise usa `navigator.sendBeacon`.

## Abordagens consideradas

| | Como funciona | A favor | Contra |
|---|---|---|---|
| **A. Tailscale + APK (escolhida)** | O Pi publica a app só dentro da rede Tailscale, com HTTPS. O APK abre esse endereço numa WebView. | Privado, grátis, sem domínio, usa o que já existe. | O Tailscale tem de estar ligado no telemóvel. |
| B. Cloudflare Tunnel + Access + APK | Endereço público protegido por um código enviado por email. | Funciona em qualquer aparelho, sem Tailscale. | Exige domínio, expõe a app à internet, e as sessões dentro do APK expiram. |
| C. Tailscale + "Adicionar ao ecrã principal" | Como A, mas sem APK. | Nada para construir nem atualizar. | Não é um APK, que é o que o Orlando pediu. |

O Orlando escolheu a **A**.

## Desenho

### 1. Pi: a app acessível na rede Tailscale

- **Pré-requisito:** a StockTracker instalada e a correr no Pi com a base de dados real, através de `deploy/instalar-pi.sh /caminho/stocktracker.db`. O plano começa por confirmar em que estado está o Pi.
- O serviço continua a escutar só em `127.0.0.1:8080`. Quem o publica na rede Tailscale é o próprio Tailscale:
  `sudo tailscale serve --bg --https=443 http://127.0.0.1:8080`
  O Tailscale trata do certificado HTTPS. A app fica em `https://<nome-do-pi>.<rede>.ts.net` e só os aparelhos da conta Tailscale do Orlando lá chegam.
- **Ação do Orlando, uma vez só, na consola do Tailscale:** ativar MagicDNS e os certificados HTTPS.
- Acrescentar este passo ao repositório: um passo opcional no instalador ou um script `deploy/tailscale.sh`, mais uma nota no README.

### 2. APK: uma casca Android para a app

Projeto Android mínimo em `android/`, em Kotlin, com uma única Activity e uma WebView:

- **Endereço do servidor:** no primeiro arranque, a app pede o endereço (`https://….ts.net`) e guarda-o no telemóvel. Pode ser alterado depois num menu. O endereço não fica no código, porque o repositório é público, e mudar o nome do Pi não obriga a novo APK.
- **A WebView tem de suportar o que as páginas usam:** JavaScript e armazenamento local, os diálogos `alert`/`confirm` e a escolha de ficheiros para importar extratos.
- **Navegação:** o botão "voltar" do Android recua na app. Links para fora do servidor abrem no browser do telemóvel.
- **Sem ligação** (Tailscale desligado ou Pi em baixo): aparece um ecrã próprio com "Liga o Tailscale e tenta outra vez", um botão para tentar de novo e outro para alterar o endereço.
- **Ícone:** o atual `images/icon.png`.
- Como o APK só mostra o que o Pi serve, qualquer alteração à app aparece no telemóvel sem reinstalar. Só é preciso um APK novo quando muda a própria casca.

### 3. Construção do APK no GitHub

- Um workflow em `.github/workflows/android.yml` constrói o APK. Corre quando é lançado à mão e quando se cria uma etiqueta `android-v*`, e publica o APK numa GitHub Release.
- O APK é assinado sempre com a mesma chave, para as atualizações se instalarem por cima da versão anterior. A chave é gerada uma vez e guardada nos *secrets* do repositório, nunca no código.
- **Instalação:** descarregar o APK da Release no telemóvel e permitir a instalação desta fonte.

### 4. Segurança

- A barreira é o Tailscale: fora dos aparelhos do Orlando, o servidor não existe.
- A ligação é HTTPS, com o certificado do Tailscale.
- *Decisão minha:* não há palavra-passe dentro da app nesta versão. O telemóvel já tem o seu bloqueio, e uma palavra-passe só se justificaria se a app ficasse pública. Pode acrescentar-se depois sem mudar o resto.

## Decidido pelo Orlando

- Só ele usa a app: uma conta e uma carteira.
- Acesso fechado, pela abordagem A (Tailscale + APK).
- A interface para o telemóvel entra já, só na Carteira e na Análise, como nos esboços aprovados.

## Decisões minhas (o Orlando pode mudar)

- O endereço do servidor é pedido no primeiro arranque, em vez de ficar dentro do APK.
- Não há palavra-passe na app nesta versão.
- O APK é construído no GitHub Actions e publicado em Releases.
- O projeto é Android nativo mínimo (Kotlin + WebView), sem frameworks como o Capacitor: não há nada para empacotar além da WebView.

## Fica para quem constrói

- O nome do pacote Android, as versões de SDK e Gradle, e o aspeto do ecrã de configuração.
- Se o passo do Tailscale fica dentro do instalador ou num script à parte.

### 5. Interface pensada para o telemóvel

**Decidido pelo Orlando:** a adaptação entra já neste trabalho. O telemóvel de referência é o Nothing Phone (3a): ecrã de 6,77″, 1080 × 2392 px, AMOLED a 120 Hz, cerca de 412 × 915 px de página no browser. No telemóvel só usa duas páginas, por esta ordem de importância:

1. **Carteira** (`portfolio.html`), nas abas Ativos e Posições.
2. **Análise** (`analysis.html`).

As outras páginas não aparecem no telemóvel.

Os esboços aprovados estão no canvas "StockTracker no telemóvel — esboços" (https://claude.ai/artifact/G5jrp5uEqGqna41XfwLKSv; 4 ecrãs, com dados reais):

- **Carteira · Ativos:** título e botão de preços em cima. Gráfico circular com o valor total e o resultado no centro, legenda das categorias por baixo, abas Ativos | Posições. Depois a lista agrupada por categoria: cada grupo abre e fecha, e o maior vem aberto. Linhas de 64 px com o símbolo, o nome, as unidades, o valor e o resultado.
- **Carteira · Posições:** o mesmo topo. Uma linha "Desde o início" que leva ao Desempenho, um botão para ordenar, filtros por categoria que deslizam para o lado, e a lista simples ordenada por valor.
- **Análise · lista:** título e botão "+ Nova", pesquisa, filtros Favoritas e Todas, e cartões com os indicadores principais a cores (saúde, P/E, PEG, P/S).
- **Análise · detalhe:** voltar, símbolo, atualizar e favorito. O preço. Os 6 indicadores de valorização em quadrados de 3 colunas, com "Cara", "Justa" ou "Barata". A saúde financeira como lista de 6 verificações. Os campos de dados e histórico ficam fechados num botão "Dados e histórico" no fundo.
- **Navegação:** barra fixa em baixo com Carteira e Análise.

**Como se constrói** (decisões minhas):
- **As mesmas páginas, com regras para ecrãs estreitos** (`@media (max-width: 600px)`) e pequenos ajustes de JavaScript. Não se fazem páginas à parte: o browser do telemóvel e o APK veem o mesmo, e o computador fica como está.
- **No ecrã estreito, a barra de navegação de cima dá lugar à barra de baixo.** A barra de baixo respeita a zona de gestos do Android (`env(safe-area-inset-bottom)`).
- **Toques:** zonas de toque com 44 px ou mais, e nenhuma ação que só funcione a passar o rato por cima.
- **No ecrã estreito, o gráfico da Carteira deixa de ter as etiquetas à volta e passa a ter a legenda por baixo.**

## Erros encontrados pelo caminho

- **Unidades do ouro:** aparecem como ×1,4269960000000002. É um arredondamento das atualizações de 4 de dezembro. A app deve mostrar as unidades com até 6 casas decimais.
