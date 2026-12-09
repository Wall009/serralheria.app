# Serralharia · AA Alternativa
Relatório diário de produção (formulário digital + painel dia/semana/mês), cadastros, fotos dos reparos e pedidos de equipamentos.

## Deploy no EasyPanel
- App tipo Dockerfile apontando para o repositório GitHub, porta 3000
- Volume persistente montado em `/data` (banco SQLite + fotos)
- Variáveis opcionais:
  - `APP_PIN`: PIN pedido ao abrir o sistema (vazio = sem senha)
  - `WEBHOOK_PEDIDOS_URL`: URL do webhook (n8n) chamada UMA vez por relatório salvo que tenha pedidos novos. Payload: `{evento:'pedidos_novos', relatorio_id, solicitante, data, pedidos:[{id,item,qtd,para,prioridade}], link}`
  - `PUBLIC_URL`: endereço público do sistema (ex.: https://serralharia.seudominio.com.br), usado no link da mensagem de WhatsApp

## Teste local
`npm i && npm start` e abra http://localhost:3000 (`node seed.js` cria dados de exemplo; não usar em produção)
