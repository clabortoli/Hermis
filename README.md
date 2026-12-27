# Hermis

Assistente pessoal de IA construído do zero, com interface de chat e painel de controle de custos em tempo real.

## Sobre o projeto

O Hermis é meu projeto pessoal para aprender desenvolvimento web e explorar como integrar APIs de inteligência artificial em uma aplicação própria. A ideia de longo prazo é evoluir para um assistente completo, capaz de executar tarefas e ajudar em outros projetos meus.

## Funcionalidades atuais

- 💬 Chat com a OpenAI (`gpt-5-mini`) ou o Claude (`claude-opus-5-6`), com histórico compartilhado
- 🔒 A IA só lê as pastas que você liberar e só escreve no próprio "quarto"
- 💰 Painel visual de custo estimado, calculado em tempo real com base no uso de tokens
- 🧠 Memória: preferências e resumos curtos no lugar da conversa inteira, o que gasta menos tokens
- 💾 Persistência de gastos entre reinicializações do servidor
- 🎨 Interface web responsiva, com tema escuro

## Tecnologias usadas

- **Frontend:** HTML, CSS e JavaScript puro
- **Backend:** Node.js + Express
- **IA:** SDKs oficiais da OpenAI e da Anthropic

## Como rodar o projeto

1. Clone este repositório
2. Entre na pasta `backend` e instale as dependências:

cd backend
npm install

3. Crie um arquivo `.env` dentro de `backend/` com suas próprias chaves de API (basta uma delas para começar):

PORT=3000
OPENAI_API_KEY=sua_chave_aqui
ANTHROPIC_API_KEY=sua_chave_aqui

4. Inicie o servidor:

npm start

5. Abra http://localhost:3000 no navegador

## Próximos passos

- Integração com Gemini (Google)
- Roteador inteligente para escolher automaticamente qual IA usar
- Versão empacotada para desktop e mobile

## Sobre mim

Este é meu primeiro projeto construído do zero, aprendendo na prática com ajuda de IA. 
Feito por Claudio Bortoli.