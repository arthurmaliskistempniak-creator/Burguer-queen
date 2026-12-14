# ♠ Burger Queen

Painéis **Telão**, **Cozinha** e **Cliente** em tempo real, imitando os de lanchonetes de fast food. Sem dependências: só `node server.js`.

## Arquivos
- `index.html`, `style.css`, `app.js`, `favicon.svg`: o site
- `server.js`: servidor (só `http`, `fs` e `path`), guarda salas e pedidos na memória e envia atualizações em tempo real (SSE). O cardápio fica no topo dele
- `package.json`: `npm start` roda o servidor

## Rodar local
```
npm start
```
Abra http://localhost:3000

## Como usar
1. Escolha **Telão**, **Cozinha** ou **Cliente**.
2. Crie uma sala (gera um código de 4 letras) ou entre com um código existente. Use o **mesmo código** nos três painéis, cada um pode estar em um aparelho.
3. O **Cliente** digita o nome e monta o pedido: lanches prontos, "Monte o seu" (ingredientes + ponto do hambúrguer), picolés e **docinhos**. Cada docinho vai **no prato** ou **na caneca** (e a pessoa escreve qual caneca quer).
   - O **Ovo de dinossauro mordido** é **item único**: depois que alguém pede, fica esgotado para todo mundo até a cozinha liberar de novo no Estoque.
4. O nome aparece no **Telão** e o pedido completo na **Cozinha**.
5. A **Cozinha** marca **pronto** (o nome vai para a coluna verde do Telão) e depois **entregue**. Ao entregar, o card do pedido some da tela do Cliente.
6. No painel **Estoque** da Cozinha dá para **esgotar** ingredientes e picolés. O Cliente vê na hora.

## Mudar o cardápio
No topo do `server.js` ficam `INGREDIENTS`, `COMBOS` (lanches prontos), `DESSERTS` (picolés) e `DOCINHOS` (use `unique: true` para item único).

## Publicar no Render
1. Suba esta pasta num repositório do GitHub.
2. No Render: **New > Web Service** e conecte o repositório.
3. Configure:
   - **Runtime:** Node
   - **Build Command:** `echo`
   - **Start Command:** `node server.js`
4. Deploy. O Render define a variável `PORT` sozinho.

## Observação
Salas e pedidos ficam só na memória. No plano gratuito do Render o serviço dorme depois de um tempo sem uso e, ao reiniciar, as salas somem: basta criar uma nova.
