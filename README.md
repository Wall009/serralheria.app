# Serralharia · AA Alternativa
Relatório diário de produção (formulário digital + painel dia/semana/mês), cadastros, fotos dos reparos e pedidos de equipamentos.

## Deploy no EasyPanel
- App tipo Dockerfile apontando para o repositório GitHub, porta 3000
- Volume persistente montado em `/data` (banco SQLite + fotos)
- Variáveis opcionais:
  - `APP_PIN`: PIN pedido ao abrir o sistema (vazio = sem senha)
  - `WEBHOOK_PEDIDOS_URL`: URL de um webhook (ex.: n8n) chamada a cada pedido novo, com item, qtd, para quê, prioridade e solicitante

## Teste local
`npm i && npm start` e abra http://localhost:3000 (`node seed.js` cria dados de exemplo; não usar em produção)
