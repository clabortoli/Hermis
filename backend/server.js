// Carrega as variáveis do arquivo .env
require('dotenv').config();
const fs = require('fs');
const path = require('path');

const CAMINHO_GASTOS = path.join(__dirname, 'gastos.json');

const express = require('express');
const cors = require('cors');
const OpenAI = require('openai');

const app = express();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Controle de custo da OpenAI
const ORCAMENTO_OPENAI = 5.00; // dólares

function carregarGastos() {
  try {
    const conteudo = fs.readFileSync(CAMINHO_GASTOS, 'utf-8');
    return JSON.parse(conteudo);
  } catch (erro) {
    return { openai: 0 };
  }
}

function salvarGastos(gastos) {
  fs.writeFileSync(CAMINHO_GASTOS, JSON.stringify(gastos, null, 2));
}

let gastos = carregarGastos();

const PRECO_ENTRADA_POR_MILHAO = 0.25; // US$ por 1 milhão de tokens de entrada
const PRECO_SAIDA_POR_MILHAO = 2.00;   // US$ por 1 milhão de tokens de saída

// Permite que o frontend converse com este backend
app.use(cors());

// Permite que o backend entenda JSON enviado pelo frontend
app.use(express.json());

// Rota de teste - só para confirmar que o servidor está de pé
app.get('/api/status', (req, res) => {
  res.json({ status: 'JARVIS backend está funcionando!' });
});

// Rota que conversa com a OpenAI
app.post('/api/chat/openai', async (req, res) => {
  try {
    const mensagemUsuario = req.body.mensagem;

    const resposta = await openai.chat.completions.create({
      model: 'gpt-5-mini',
      messages: [
        { role: 'user', content: mensagemUsuario }
      ],
    });

    const textoResposta = resposta.choices[0].message.content;

    // Calcula o custo real dessa mensagem
    const tokensEntrada = resposta.usage.prompt_tokens;
    const tokensSaida = resposta.usage.completion_tokens;

    const custoEntrada = (tokensEntrada / 1000000) * PRECO_ENTRADA_POR_MILHAO;
    const custoSaida = (tokensSaida / 1000000) * PRECO_SAIDA_POR_MILHAO;
    const custoMensagem = custoEntrada + custoSaida;

    gastos.openai += custoMensagem;
    salvarGastos(gastos);

    res.json({ resposta: textoResposta });

  } catch (erro) {
    console.error('Erro ao chamar a API da OpenAI:', erro.message);
    res.status(500).json({ erro: 'Falha ao conversar com a OpenAI' });
  }
});

// Rota que informa o gasto estimado da OpenAI
app.get('/api/usage', (req, res) => {
  const saldoRestante = ORCAMENTO_OPENAI - gastos.openai;
  const percentualRestante = (saldoRestante / ORCAMENTO_OPENAI) * 100;

  res.json({
    openai: {
      orcamento: ORCAMENTO_OPENAI,
      gasto: gastos.openai,
      saldo: saldoRestante,
      percentual: percentualRestante,
    }
  });
});

const PORTA = process.env.PORT || 3000;

app.listen(PORTA, () => {
  console.log(`JARVIS backend rodando em http://localhost:${PORTA}`);
});