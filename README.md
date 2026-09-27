# Hermis

Assistente pessoal de IA construído do zero, com interface de chat e painel de controle de custos em tempo real.

## Sobre o projeto

O Hermis é meu projeto pessoal para aprender desenvolvimento web e explorar como integrar APIs de inteligência artificial em uma aplicação própria. A ideia de longo prazo é evoluir para um assistente completo, capaz de executar tarefas e ajudar em outros projetos meus.

## Funcionalidades atuais

- 💬 Chat funcional com a API da OpenAI (modelo `gpt-5-mini`)
- 💰 Painel visual de custo estimado, calculado em tempo real com base no uso de tokens
- 💾 Persistência de gastos entre reinicializações do servidor
- 🎨 Interface web responsiva, com tema escuro

## Tecnologias usadas

- **Frontend:** HTML, CSS e JavaScript puro
- **Backend:** Node.js + Express
- **IA:** SDK oficial da OpenAI

## Como rodar o projeto

1. Clone este repositório
2. Entre na pasta `backend` e instale as dependências:

cd backend
npm install

3. Crie um arquivo `.env` dentro de `backend/` com sua própria chave de API:

PORT=3000
OPENAI_API_KEY=sua_chave_aqui

4. Inicie o servidor:

node server.js

5. Abra o arquivo `frontend/index.html` no navegador (recomendo usar a extensão Live Server do VS Code)

## Próximos passos

- Integração com Claude (Anthropic) e Gemini (Google)
- Roteador inteligente para escolher automaticamente qual IA usar
- Sistema de memória e histórico de conversas
- Versão empacotada para desktop e mobile

## Sobre mim

Este é meu primeiro projeto construído do zero, aprendendo na prática com ajuda de IA. 
Feito por Claudio Bortoli.