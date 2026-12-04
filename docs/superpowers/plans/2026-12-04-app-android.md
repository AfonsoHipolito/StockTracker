# StockTracker no telemóvel — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Carteira e a Análise passam a ter interface própria para o telemóvel, e um APK Android abre a StockTracker a correr no Raspberry Pi através do Tailscale.

**Architecture:** As mesmas páginas web ganham regras para ecrãs estreitos (`@media (max-width: 600px)`) e pequenos ajustes de JavaScript, sem páginas novas. O Pi publica a app na rede Tailscale com `tailscale serve`, mantendo o serviço em `127.0.0.1:8080`. O APK é uma app Kotlin mínima com uma WebView, construída e assinada no GitHub Actions.

**Tech Stack:** HTML/CSS/JS sem frameworks e Chart.js (existentes); Python 3 `server.py` (sem alterações); Kotlin, Android Gradle Plugin 8.7.3, Gradle 8.11.1, JDK 17, minSdk 26 e target/compileSdk 35; GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-app-android-design.md`. Os esboços aprovados estão em https://claude.ai/artifact/G5jrp5uEqGqna41XfwLKSv: `Main` (Carteira · Ativos), `Posicoes`, `Analise` e `AnaliseDetalhe`.

## Global Constraints

- O ecrã de referência é o Nothing Phone (3a), com cerca de 412 × 915 px de página. As regras do telemóvel aplicam-se a `max-width: 600px`, e a largura não é fixada.
- **Acima de 600 px, o computador fica exatamente como está hoje.**
- No telemóvel só existem a Carteira (`portfolio.html`) e a Análise (`analysis.html`). A barra de baixo tem só esses dois destinos.
- **Cores** (as do `:root` existente): fundo `#000000`, barra `#0d0d0d`, texto `#ffffff`, secundário `#888888`/`#8c8c8c`, positivo `#00c096`, negativo `#e64c4c` (no telemóvel `#ff6b6b`, por contraste), linhas `#1f1f1f`, destaque `#3d9be9`.
- **Medidas:** zonas de toque com 44 px ou mais. Linhas de posição com 64 px. A barra de baixo tem 72 px mais `env(safe-area-inset-bottom)`.
- Os textos novos passam pelo `t()` do `scripts/i18n.js`, com chave em `pt` e `en`.
- O repositório é público. Nenhum endereço do Pi, chave ou palavra-passe entra no código.
- O serviço do Pi continua a escutar só em `127.0.0.1:8080` (`deploy/stocktracker.service` não muda).

## Review Focus

1. **Tamanho de visualização maior no Android** (largura de 360 px): nada pode transbordar na horizontal, e os nomes longos cortam-se com "…". Verifica-se a 360 × 800 nas Tarefas 3 e 4.
2. **Pi em baixo com o Tailscale ligado:** o `tailscale serve` responde 502. O APK tem de mostrar o ecrã de erro e não uma página em branco. Fica coberto pelo teste de `isServerError` na Tarefa 5.
3. **Endereço mal escrito no primeiro arranque** (sem `https://`, com espaços, com `/portfolio.html` no fim): tem de ficar normalizado ou ser recusado com uma mensagem. Fica coberto pelos testes de `normalizeServerUrl` na Tarefa 5.
4. **Carteira vazia, ou só com Real Estate:** a legenda e a lista têm de mostrar o estado vazio que já existe, sem erros na consola. Verifica-se na Tarefa 3, com `hiddenTypes` calculado sobre uma lista vazia.
5. **Rodar o telemóvel ou alargar a janela de 412 para 1280 px sem recarregar:** o gráfico volta às etiquetas exteriores, e a barra de cima volta sem duplicar a de baixo. Verifica-se nas Tarefas 2 e 3 com `matchMedia(...).addEventListener('change', …)`.

## Como verificar a interface (Tarefas 2 a 4)

As páginas são servidas diretamente da pasta `webapp/`, por isso não é preciso reiniciar nada. Copia os ficheiros alterados para `/home/workafonso/StockTracker/webapp/` no computador do Orlando, abre `http://localhost:8080/<página>` no browser da app de computador e usa `resize_window` com 412 × 915, 360 × 800 e 1280 × 900. Compara com o artboard correspondente do canvas. No fim, repõe `resize_window` com `preset: "desktop"`.

## Ficheiros

| Ficheiro | Responsabilidade |
|---|---|
| `webapp/scripts/format.js` (novo) | `fmtUnits()`, formatação de unidades partilhada |
| `webapp/tests/format.test.js` (novo) | testes `node --test` de `fmtUnits` |
| `webapp/scripts/navbar.js` | barra de baixo no ecrã estreito |
| `webapp/styles/style.css` | nova secção final `/* ── Telemóvel (≤600px) ── */` com todas as regras do telemóvel |
| `webapp/views/portfolio.html` | legenda, cabeçalho e lista na versão telemóvel |
| `webapp/views/analysis.html` | lista e detalhe na versão telemóvel |
| `webapp/scripts/i18n.js` | chaves novas |
| `android/**` (novo) | app Android |
| `.github/workflows/android.yml` (novo) | construção, testes e Release do APK |
| `deploy/tailscale.sh` (novo) e `README.md` | publicar a app na rede Tailscale |

---

### Task 1: Unidades sem erros de arredondamento

**Files:**
- Create: `webapp/scripts/format.js`
- Create: `webapp/tests/format.test.js`
- Modify: `webapp/views/portfolio.html`: `positionRow()` (linha `const ustr = …`) e um `<script src="format.js">` antes do script da página

**Interfaces:**
- Produces: `fmtUnits(n: number) -> string`, global no browser (`window.fmtUnits`) e `module.exports = { fmtUnits }` quando `module` existe.

- [ ] **Step 1: Escrever o teste que falha**

```js
const test = require('node:test');
const assert = require('node:assert');
const { fmtUnits } = require('../scripts/format.js');
test('corta o ruído de vírgula flutuante', () => assert.strictEqual(fmtUnits(1.4269960000000002), '1,426996'));
test('inteiros sem casas', () => assert.strictEqual(fmtUnits(200), '200'));
test('tira zeros à direita', () => assert.strictEqual(fmtUnits(3.5), '3,5'));
test('até 6 casas', () => assert.strictEqual(fmtUnits(0.0063672), '0,006367'));
test('não-número', () => assert.strictEqual(fmtUnits(NaN), '—'));
```

- [ ] **Step 2: Confirmar que falha.** Corre `node --test webapp/tests/`. Esperado: FAIL com "Cannot find module '../scripts/format.js'".
- [ ] **Step 3: Implementar `fmtUnits`.** Arredonda a 6 casas (`toFixed(6)`), tira os zeros à direita e o ponto final, e troca `.` por `,`. Em `positionRow()`, `ustr` passa a ser `fmtUnits(p.units)`.
- [ ] **Step 4: Confirmar que passa.** Corre `node --test webapp/tests/`. Esperado: 5 pass. Na Carteira do computador, o ouro passa a mostrar `×1,426996`.
- [ ] **Step 5: Commit.** `git commit -m "Unidades mostradas com até 6 casas decimais"`

### Task 2: Moldura do telemóvel e barra de baixo

**Files:**
- Modify: `webapp/scripts/navbar.js`: em `mountNavbar(activePage)`, a seguir ao `el.innerHTML`
- Modify: `webapp/styles/style.css`: nova secção no fim do ficheiro
- Modify: `webapp/views/portfolio.html` e `webapp/views/analysis.html`: `<meta name="viewport">` e `<meta name="theme-color" content="#000000">`
- Modify: `webapp/scripts/i18n.js`: nenhuma chave nova (usa `nav.link_portfolio` e `nav.link_analysis`)

**Interfaces:**
- Produces: `<nav class="bottom-nav" aria-label="…">` com `a.bottom-nav-link` (`.active` na página atual), acrescentado ao `document.body` uma única vez. A classe `is-mobile` fica em `document.documentElement` enquanto `matchMedia('(max-width: 600px)')` for verdadeiro, e é atualizada no evento `change`. As Tarefas 3 e 4 usam `is-mobile` e a mesma media query.

- [ ] **Step 1: Viewport.** Nas duas páginas, `content="width=device-width, initial-scale=1.0, viewport-fit=cover"`, mais a meta `theme-color`.
- [ ] **Step 2: Barra de baixo.** Em `mountNavbar`, cria a barra uma só vez (verifica se `.bottom-nav` já existe). Leva os ícones e os rótulos do esboço `Main`: um círculo com um quarto para a Carteira e barras para a Análise, em SVG de traço com `aria-hidden="true"`. O item ativo tem a pílula `#1d2f40` de 56 × 30 px. Junta também o listener de `matchMedia` que mantém `is-mobile` atualizado.
- [ ] **Step 3: CSS.** No ecrã estreito, `.navbar` desaparece e `.bottom-nav` fica fixa em baixo: `height: calc(72px + env(safe-area-inset-bottom))`, `padding-bottom: env(safe-area-inset-bottom)`, fundo `#0d0d0d`, linha `#1f1f1f`. O `body` ganha `padding-bottom` igual. Acima de 600 px, `.bottom-nav { display: none }`.
- [ ] **Step 4: Verificar** (ver "Como verificar a interface"):
  - A 412 × 915, na Carteira e na Análise, não há barra de cima, a barra de baixo aparece e o item ativo está certo.
  - A 1280 × 900, não há barra de baixo e a barra de cima está igual à de antes.
  - Alargar de 412 para 1280 sem recarregar troca as barras.
  - A consola não tem erros.
- [ ] **Step 5: Commit.** `git commit -m "Barra de navegação em baixo no telemóvel"`

### Task 3: Carteira no telemóvel

**Files:**
- Modify: `webapp/views/portfolio.html`: o bloco `.port-tabs` (linhas 15–29), `.chart-wrap` (32–39), `positionRow()`, `renderAtivosList()`, `initChart()`/`externalLabelsPlugin`, `init()`
- Modify: `webapp/styles/style.css`: a secção do telemóvel
- Modify: `webapp/scripts/i18n.js`: `pf.mobile_title` ("Carteira"/"Portfolio"), `pf.chart_total_label` ("Valor total"/"Total value"), `pf.since_start_link` ("Desde o início"/"Since start")

**Interfaces:**
- Consumes: a classe `is-mobile` (Tarefa 2) e `fmtUnits` (Tarefa 1).
- Produces: `renderChartLegend()`, que preenche `#chart-legend` a partir de `chartItems` (rótulo, percentagem com 1 casa e cor) e é chamada sempre que `updateChart()` corre. `isMobile()`, que devolve `matchMedia('(max-width: 600px)').matches`.

- [ ] **Step 1: Cabeçalho.** Junta antes de `.port-tabs` um `<header class="mobile-head">` com um `h1` (`pf.mobile_title`) e o `#price-status` existente, mudado para dentro dele com `appendChild` quando `isMobile()`, e devolvido ao lugar quando deixa de ser. Esconde `#open-edit` no ecrã estreito: no telemóvel não se edita.
- [ ] **Step 2: Gráfico.** No ecrã estreito, `.chart-wrap` tem 224 × 224 px e fica centrado. `externalLabelsPlugin.afterDraw` devolve logo se `isMobile()`. O rótulo do centro passa a "Valor total" (`pf.chart_total_label`). Junta `<div id="chart-legend" class="chart-legend">` a seguir a `.chart-wrap`, escondido acima de 600 px. O `change` da media query chama `chart.update()`.
- [ ] **Step 3: Ordem no ecrã estreito:** cabeçalho, gráfico e legenda, abas Ativos | Posições (o controlo segmentado do esboço: fundo `#121212`, ativo `#262626`, raio 14/10 px), e a lista. O `.port-split` passa a coluna única.
- [ ] **Step 4: Linhas.** Em `positionRow()`, junta `<span class="pos-value">${fmtEur(p.total)}</span>` no início de `.pos-pnl-group` e põe o total da linha de unidades num `<span class="pos-units-total">`. No ecrã estreito, mostra `.pos-value`, esconde `.pos-units-total` e junta o resultado em € e em % numa só linha (`▲ +87,77 € · +5,02 %`). As linhas têm 64 px e o nome corta com "…". Acima de 600 px nada muda.
- [ ] **Step 5: Grupos.** Na primeira renderização em `isMobile()`, se `hiddenTypes` estiver vazio, esconde todos os tipos exceto o de maior total. Com a carteira vazia não esconde nada. No ecrã estreito, o cabeçalho do grupo mostra o ponto, o nome e `· N` à esquerda, e o total, a % e o ▾/▸ à direita.
- [ ] **Step 6: Posições.** No ecrã estreito: `#perf-text` fica numa linha com o link Desempenho ("Desde o início −5,92 % · Desempenho ›"), o botão de ordenar é uma pílula de 34 px, e `#pos-filter-pills` fica numa só linha que desliza (`flex-wrap: nowrap; overflow-x: auto`), com a pílula ativa em `#10253a` e borda `#3d9be9`.
- [ ] **Step 7: Verificar** a 412 × 915 contra os esboços `Main` e `Posicoes`, a 360 × 800 (sem deslocamento horizontal: `document.documentElement.scrollWidth <= innerWidth`) e a 1280 × 900 (igual a antes, com etiquetas exteriores). Confirma também que a consola não tem erros.
- [ ] **Step 8: Commit.** `git commit -m "Carteira adaptada ao telemóvel"`

### Task 4: Análise no telemóvel

**Files:**
- Modify: `webapp/views/analysis.html`: `.analysis-header`, `renderGrid()` (linhas 446–530), `#an-detail-view` (26–169), `renderRatios()`, `renderHealth()`
- Modify: `webapp/styles/style.css`: a secção do telemóvel
- Modify: `webapp/scripts/i18n.js`: `an.mobile_title` ("Análise"), `an.new_btn` ("+ Nova"/"+ New"), `an.filter_favorites` ("★ Favoritas"/"★ Favourites"), `an.filter_all` ("Todas"/"All"), `an.search_placeholder_mobile` ("Procurar ações analisadas"/"Search analysed stocks"), `an.verdict_short_undervalued` ("Barata"/"Cheap"), `an.verdict_short_fair` ("Justa"/"Fair"), `an.verdict_short_overvalued` ("Cara"/"Expensive"), `an.data_and_history` ("Dados e histórico"/"Data and history"), `an.edit_link` ("editar ›"/"edit ›")

**Interfaces:**
- Consumes: `is-mobile` (Tarefa 2) e `isMobile()` (copiada para esta página ou movida para `format.js`: escolhe uma e usa-a nas duas páginas).
- Produces: `listFilter` (`'fav' | 'all'`, que começa em `'fav'` quando há favoritas) e `listQuery` (texto) no estado da página. `renderGrid()` filtra por `interested` e por `ticker`/`name` (sem distinguir maiúsculas).

- [ ] **Step 1: Lista.** No ecrã estreito, o cabeçalho mostra "Análise" e o botão "+ Nova", que faz o mesmo que o cartão novo existente (o cartão fica escondido). Por baixo vêm o campo de pesquisa (46 px, raio 23, `#121212`) e as pílulas Favoritas · N e Todas · N. Os cartões ficam numa coluna. Cada cartão mostra o símbolo, o nome cortado, ★ e o preço à direita, e os mini-indicadores existentes (a nota de saúde e os `miniBadge`) com as cores good/warn/bad do esboço `Analise`.
- [ ] **Step 2: Detalhe, ordem.** No ecrã estreito, a ordem é esta:
  - o cabeçalho existente (voltar, símbolo/nome, 🔄, ☆; o ✕ fica escondido no telemóvel);
  - o preço grande (novo `#an-price-display`) e o aviso de câmbio numa linha pequena;
  - a Valorização em grelha de 3 colunas;
  - a Saúde financeira como lista;
  - o botão "Dados e histórico · editar ›".
  O botão alterna a classe `an-edit-open` em `#an-detail-view`, e só com ela aparece a coluna dos campos (`.an-detail-col` com os inputs). Acima de 600 px nada muda.
- [ ] **Step 3: Quadrados de valorização.** No ecrã estreito, `renderRatios()` usa `an.verdict_short_*` no selo. Cada quadrado mostra o rótulo (12 px, `#8c8c8c`), o valor (20 px, 700) e o selo. A ordem é P/E, Fwd P/E, P/S, PEG, PEG Fwd, PEGY, como no esboço `AnaliseDetalhe`.
- [ ] **Step 4: Saúde financeira.** No ecrã estreito, cada verificação é uma linha de 44 px: ícone ✓, ✗ ou — conforme o veredito, o rótulo e o valor à direita. O título leva `N/6` no lado direito. A tendência do FCF mostra as pílulas por ano.
- [ ] **Step 5: Verificar** a 412 × 915 contra `Analise` e `AnaliseDetalhe` (abre a PLTR), a 360 × 800 sem deslocamento horizontal, e a 1280 × 900 igual a antes. Confirma que "Dados e histórico" abre e fecha os campos e que editar um valor continua a gravar (o estado `an-save-status` mostra gravado).
- [ ] **Step 6: Commit.** `git commit -m "Análise adaptada ao telemóvel"`

### Task 5: App Android (WebView)

**Files:**
- Create: `android/settings.gradle.kts`, `android/build.gradle.kts`, `android/gradle.properties`, `android/gradle/wrapper/*`, `android/gradlew` e `android/gradlew.bat` (gerados com `gradle wrapper --gradle-version 8.11.1` em `android/`)
- Create: `android/app/build.gradle.kts`: `namespace` e `applicationId` `com.stocktracker.app`, versionCode 1, versionName "1.0", assinatura `release` lida das variáveis de ambiente `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD`
- Create: `android/app/src/main/AndroidManifest.xml`: `INTERNET`; `usesCleartextTraffic="false"`; `MainActivity` (launcher, `configChanges="orientation|screenSize|screenLayout|keyboardHidden"`); `SetupActivity`; e um atalho estático "Alterar endereço" (`res/xml/shortcuts.xml`) que abre `SetupActivity`
- Create: `android/app/src/main/java/com/stocktracker/app/ServerUrl.kt`, `MainActivity.kt`, `SetupActivity.kt`
- Create: `android/app/src/main/res/layout/activity_main.xml` (a WebView e uma vista de erro sobreposta), `activity_setup.xml`, `values/strings.xml` (pt), `values/themes.xml` (fundo `#000000`, barras pretas), e os `mipmap-*/ic_launcher.png` gerados de `webapp/images/icon.png` (48/72/96/144/192 px)
- Test: `android/app/src/test/java/com/stocktracker/app/ServerUrlTest.kt`
- Modify: `.gitignore`: `android/.gradle/`, `android/build/`, `android/app/build/`, `android/local.properties`, `*.jks`

**Interfaces:**
- Produces:
  - `object ServerUrl { fun normalize(input: String): String?; fun isServerError(statusCode: Int): Boolean }`
  - `SharedPreferences` `"stocktracker"`, com a chave `"server_url"`.

- [ ] **Step 1: Escrever os testes que falham** (`ServerUrlTest`, JUnit 4)

```kotlin
@Test fun acrescentaHttps() = assertEquals("https://pi.tail1234.ts.net/", ServerUrl.normalize("pi.tail1234.ts.net"))
@Test fun tiraEspacosECaminho() = assertEquals("https://pi.tail1234.ts.net/", ServerUrl.normalize("  https://pi.tail1234.ts.net/portfolio.html "))
@Test fun mantemPorta() = assertEquals("https://pi.tail1234.ts.net:8443/", ServerUrl.normalize("https://pi.tail1234.ts.net:8443"))
@Test fun recusaHttp() = assertNull(ServerUrl.normalize("http://pi.tail1234.ts.net"))
@Test fun recusaVazio() = assertNull(ServerUrl.normalize("   "))
@Test fun recusaLixo() = assertNull(ServerUrl.normalize("https://"))
@Test fun erro502() = assertTrue(ServerUrl.isServerError(502))
@Test fun ok200() = assertFalse(ServerUrl.isServerError(200))
```

- [ ] **Step 2: Workflow e falha esperada.** Cria `.github/workflows/android.yml`:
  - **Corre** em `workflow_dispatch` e em `push` de tags `android-v*`.
  - **Ambiente:** ubuntu-latest, `actions/setup-java@v4` (temurin 17) e `android-actions/setup-android@v3`.
  - **Chave:** descodifica o secret `ANDROID_KEYSTORE_B64` para `$RUNNER_TEMP/release.jks` e exporta `ANDROID_KEYSTORE_PATH`.
  - **Construção:** `./gradlew testDebugUnitTest assembleRelease` em `android/`.
  - **Resultados:** `actions/upload-artifact@v4` com `app/build/outputs/apk/release/*.apk`. Numa tag, `softprops/action-gh-release@v2` publica o APK com o nome `StockTracker-<tag>.apk`.
  Faz push do ramo e lança o workflow (`gh api -X POST repos/AfonsoHipolito/stocktracker/actions/workflows/android.yml/dispatches -f ref=app-android`). Esperado: FAIL por `ServerUrl` não existir.
- [ ] **Step 3: Implementar `ServerUrl`.** Com `java.net.URI`: tira os espaços, acrescenta `https://` se não houver esquema, recusa o que não for `https` ou não tiver host, e devolve `https://<host>[:porta]/`. `isServerError` é verdadeiro para 500–599.
- [ ] **Step 4: Ecrãs.**
  - **`SetupActivity`:** um campo e o botão "Guardar". O texto passa por `normalize`; se vier `null`, mostra "Endereço inválido — usa o endereço https do teu Pi no Tailscale". Se for válido, grava e abre `MainActivity`.
  - **`MainActivity` sem endereço:** abre `SetupActivity`.
  - **`MainActivity` com endereço:** carrega `server_url + "portfolio.html"` com JavaScript e `domStorageEnabled` ativos.
  - **Diálogos:** um `WebChromeClient` mostra `alert`/`confirm`, e `onShowFileChooser` usa `ActivityResultContracts.GetContent` com o filtro `*/*`, para os `.csv`/`.xlsx`.
  - **Erros:** `onReceivedError` e `onReceivedHttpError` com `isServerError` mostram, só para o pedido principal, a vista de erro: "Não foi possível chegar ao Pi", "Liga o Tailscale e tenta outra vez", e os botões "Tentar de novo" e "Alterar endereço".
  - **Links externos:** em `shouldOverrideUrlLoading`, um host diferente do do servidor abre com `ACTION_VIEW`.
  - **Botão voltar:** com `OnBackPressedDispatcher`, faz `goBack()` se puder e, se não, fecha a app.
- [ ] **Step 5: Chave de assinatura.** Gera-a uma vez, localmente:
  `keytool -genkeypair -v -keystore stocktracker-release.jks -alias stocktracker -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=StockTracker"`, com palavras-passe aleatórias de 32 caracteres. Grava os 4 secrets com `gh secret set` no repositório. Copia o `.jks` e um `.txt` com as palavras-passe para `/home/workafonso/StockTracker-chave-android/`, fora do repositório. Sem esta chave não se consegue instalar uma atualização por cima da versão anterior. Se o `gh secret set` for recusado, pede ao Orlando para criar os 4 secrets em Settings › Secrets and variables › Actions.
- [ ] **Step 6: Confirmar que passa.** Volta a lançar o workflow. Esperado: os testes passam e há um artefacto `app-release.apk`, assinado (`apksigner verify` no workflow, a seguir ao `assembleRelease`).
- [ ] **Step 7: Commit.** `git commit -m "App Android: WebView para a StockTracker no Pi"`

### Task 6: Publicar a app na rede Tailscale do Pi

**Files:**
- Create: `deploy/tailscale.sh`
- Modify: `README.md`: secção "No telemóvel (Tailscale + APK)"

**Interfaces:**
- Consumes: o serviço `stocktracker` em `127.0.0.1:8080` (de `deploy/instalar-pi.sh`).
- Produces: a app em `https://<nome-do-pi>.<rede>.ts.net/`, o endereço que se escreve no APK.

- [ ] **Step 1: Script.** Tem `set -euo pipefail` e exige root. Falha com uma mensagem clara se `tailscale` não existir ou se `curl -fsS http://127.0.0.1:8080/api/cache-status` falhar (diz para correr primeiro o `instalar-pi.sh`). Corre `tailscale serve --bg --https=443 http://127.0.0.1:8080` e imprime o endereço, com `tailscale status --json | python3 -c 'import json,sys; print("https://" + json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))'`. Se o `serve` falhar por falta de certificados, explica como ativar o MagicDNS e os HTTPS Certificates em https://login.tailscale.com/admin/dns.
- [ ] **Step 2: Verificar a sintaxe.** Corre `bash -n deploy/tailscale.sh && shellcheck deploy/tailscale.sh` (se houver shellcheck). Esperado: sem erros.
- [ ] **Step 3: README.** Escreve a secção com os passos para o Orlando:
  1. `sudo bash deploy/instalar-pi.sh /caminho/stocktracker.db` (se o Pi ainda não tiver a app);
  2. ativar o MagicDNS e os HTTPS Certificates na consola do Tailscale;
  3. `sudo bash deploy/tailscale.sh`;
  4. descarregar o APK da Release no telemóvel, instalar, e escrever o endereço que o script mostrou.
- [ ] **Step 4: Commit.** `git commit -m "Publicar a StockTracker na rede Tailscale"`
- [ ] **Step 5: Verificação com o Orlando.** No Pi, ele corre os passos da secção do README. No telemóvel com o Tailscale ligado, o APK abre a Carteira. Com o Tailscale desligado, aparece o ecrã de erro.
