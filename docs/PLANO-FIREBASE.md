# Plano: Login Google, listas compartilhadas e PWA

Status: implementado e configurado (projeto Firebase `shopping-list-c69c3`).

Objetivo: manter o app no GitHub Pages (repo público), adicionar login com Google via Firebase, sincronizar listas em tempo real entre pessoas autorizadas ("Casas") e permitir instalar o app pelo Chrome (PWA).

## Decisões

- **Firebase Auth (Google) + Firestore**, carregados via CDN (SDK modular, sem build).
- A config web do Firebase fica no código (é pública por natureza). Quem protege os dados são as **regras do Firestore**.
- **Admin único**: o e-mail do Felipe, fixo no código e nas regras (felipewind@gmail.com).
- **Lista de autorizados** (allowlist) no Firestore, editada só pelo admin na tela "Usuários".
- **Não autorizado ou deslogado** = modo local atual (localStorage, offline), sem acesso ao Firestore.
- **Casas**: usuário autorizado cria uma casa e convida membros por e-mail (o membro também precisa estar na allowlist). Cada um só vê as casas das quais é membro.
- **Offline**: cache persistente do Firestore (`persistentLocalCache`) para funcionar sem sinal no mercado; sincroniza ao voltar.
- **Migração**: no primeiro login autorizado, oferecer copiar os grupos do localStorage para uma casa.

## Modelo de dados (Firestore)

```
allowlist/{email}                  { addedAt, addedBy }
grupos/{grupoId}                   { nome, ownerEmail, membros: [emails], produtos: [nomes], categorias, lembretes: [nomes], categoriasLembretes, createdAt }
grupos/{grupoId}/listas/{listaId}    { nome, tipo: 'compra'|'lembrete'|'pendencia' (sem tipo = compra), ordem, createdAt }
grupos/{grupoId}/listas/{listaId}/itens/{itemId}
                                   { nome, qtd, obs (pendências), feito, ordem, updatedAt, updatedBy }
```

- E-mails sempre em minúsculas.
- `grupos`/`itens` espelham o formato atual (`groups[].items[]`) para reaproveitar a renderização.
- Itens em subcoleção (e não array) para evitar conflito quando duas pessoas marcam itens ao mesmo tempo.
- `produtos` (autocomplete aprendido) fica no doc da casa; a lista padrão (`products.js`) continua local.

## Regras de segurança (esboço)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    function email()     { return request.auth.token.email.lower(); }
    function signedIn()  { return request.auth != null && request.auth.token.email_verified; }
    function isAdmin()   { return signedIn() && email() == 'felipewind@gmail.com'; }
    function allowed()   { return isAdmin() || (signedIn() && exists(/databases/$(db)/documents/allowlist/$(email()))); }
    function membro(c)   { return allowed() && email() in get(/databases/$(db)/documents/casas/$(c)).data.membros; }

    match /allowlist/{e} {
      allow get: if signedIn() && e == email();   // cada um checa se está autorizado
      allow list, write: if isAdmin();
    }
    match /casas/{c} {
      allow read: if allowed() && email() in resource.data.membros;
      allow create: if allowed() && request.resource.data.ownerEmail == email()
                    && email() in request.resource.data.membros;
      allow update: if membro(c);                  // renomear, convidar, produtos
      allow delete: if allowed() && resource.data.ownerEmail == email();
      match /{sub=**} { allow read, write: if membro(c); }
    }
  }
}
```

Consulta das casas do usuário: `where('membros', 'array-contains', email)` (compatível com a regra de leitura).

## O que o Felipe faz no console (uma vez)

1. Em <https://console.firebase.google.com> criar o projeto (ex.: `lista-compras`). Analytics pode ficar desligado.
2. **Authentication → Sign-in method → Google → Ativar** (definir e-mail de suporte).
3. **Authentication → Settings → Authorized domains → adicionar `felipewind.github.io`** (`localhost` já vem).
4. **Firestore Database → Criar banco** em modo produção, região `southamerica-east1` (São Paulo).
5. **Configurações do projeto → Seus apps → Web (`</>`)** registrar o app (sem Hosting) e me mandar o objeto `firebaseConfig`.
6. Confirmar o e-mail Google que será o admin.
7. Depois que eu commitar `firestore.rules`, colar o conteúdo em **Firestore → Regras → Publicar** (ou rodar `firebase deploy --only firestore:rules`).

Plano gratuito (Spark) é suficiente para esse uso.

## Fases de implementação

**Fase 1: PWA** (independente do Firebase)
- `manifest.webmanifest` (nome, cores, `display: standalone`, `start_url: ./`), ícones 192/512 e maskable.
- `sw.js`: cache dos arquivos estáticos (cache-first com versão), registrado no `index.html`.
- Resultado: "Instalar app" no Chrome, abre offline.

**Fase 2: Login e camada de dados**
- `firebase.js`: init com a config, `persistentLocalCache`, login com `signInWithPopup` (fallback `signInWithRedirect` no app instalado), logout.
- Refatorar `app.js` para usar um "store" com duas implementações: `LocalStore` (atual) e `CloudStore` (Firestore com `onSnapshot`). As funções de render não mudam.
- Ao logar: checar admin/allowlist. Autorizado → `CloudStore`; senão → aviso "sem acesso, usando modo local".
- Botão de conta no topo (foto/e-mail, sair).

**Fase 3: Admin "Usuários"**
- Tela visível só para o admin: listar, adicionar e remover e-mails da allowlist.

**Fase 4: Casas**
- Seletor de casa no topo (lembra a última usada).
- Criar, renomear e excluir casa; convidar/remover membros por e-mail; sair da casa.
- Grupos e itens em tempo real dentro da casa selecionada.

**Fase 5: Migração**
- No primeiro login autorizado com dados locais: "Copiar suas listas para a casa X?" (batch write). Mantém o localStorage como backup.

**Fase 6: Testes e publicação**
- Testar regras no Emulator/Rules Playground (autorizado, não autorizado, não membro).
- Testar offline (modo avião) e sincronização entre dois aparelhos.
- Commitar `firestore.rules` no repo e publicar.

## Futuro (fora do escopo agora)

- APK via Bubblewrap/PWABuilder (TWA) e talvez Play Store (precisa `assetlinks.json` no domínio).
- Cadastro aberto ou "convite para uma casa já concede acesso" (trocar a checagem de allowlist nas regras).

## Compras (foto do cupom) — v0.2.0

- Botão "📷 Registrar compra" (só logado numa casa). Fotos reduzidas no aparelho e enviadas ao Gemini (`gemini-3.8-flash`) via Firebase AI Logic (`compras.js`). A foto não é guardada; o CPF não é pedido nem gravado.
- Conferência: mercado, data, total, forma (Débito/Crédito/Alimentação, sugerida pelo cupom), de quem (membro da casa), e cada item ligado a um produto do catálogo.
- Dados: `grupos/{id}/compras/{chave de 44 dígitos ou auto}`, `grupos/{id}/meta/aliases` { m: {nomeCupom → produto} }, `grupos/{id}/meta/precos` { m: {produto → preço, unidade, mercado, data} }.
- As regras atuais já cobrem (subcoleções da casa: só membros).
- Console: Firebase AI Logic → Começar → Gemini Developer API. Opcional: App Check (reCAPTCHA) para só o site chamar a IA.

## Internet, recorrentes e análise — v0.3.0

- Registrar compra aceita foto, print ou PDF (pedido online) e lançamento à mão. Campo `canal` (Loja/Internet), `entrega`, frete como item sem produto. Forma ganhou "PIX/Outro" (`Outro`).
- Recorrentes: no histórico do produto (toque no preço), "comprar de novo a cada N dias" + lista destino. `grupos/{id}/meta/recorrentes` { m: {produto → {produto, dias, lista, addedFor}} }. Última compra vem de `meta/precos`. Faltando ≤3 dias, o item entra na lista uma vez por ciclo; a tela inicial mostra os recorrentes.
- 📊 Análise (`analise.js`): filtros (período, canal, forma, pessoa), totais, barras por mês, categoria, mercado, forma, pessoa, produtos que mais pesam e maiores altas de preço.

## Casa → Grupo (0.4.0, 2026-12-14)
- "Casa" virou "Grupo" na tela e no banco; os antigos "grupos" (Mercado, Farmácia...) viraram "listas".
- Novo caminho: `grupos/{id}` com `listas/{id}/itens`, `compras`, `meta`. Em `meta/recorrentes`, o campo `grupo` virou `lista`.
- Migração feita e conferida em 2026-12-14 (0.4.0); código de migração e regra de `casas` removidos na 0.4.2.

## Editar item (0.8.0, 2026-12-25)
- ✏️ em cada item de Compras/Lembretes: nome e quantidade. Se o produto tem registros, renomear vale para tudo: `compras[].itens[].produto`, `meta/aliases`, `meta/precos`, `meta/recorrentes`, catálogo, categoria e as outras listas de compras (precisa de internet).
- Se o novo nome já tem registros próprios, a tela pergunta: só trocar o item (padrão) ou juntar os históricos. Sem registros, muda só o item da lista.
