// Carrega as variáveis do arquivo .env
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const OpenAI = require('openai');

const app = express();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// Caminhos dos arquivos de dados
const CAMINHO_GASTOS = path.join(__dirname, 'gastos.json');
const CAMINHO_HISTORICO = path.join(__dirname, 'historico.json');
const CAMINHO_CONFIGURACAO = path.join(__dirname, 'configuracao.json');

function carregarConfiguracao() {
  try {
    const conteudo = fs.readFileSync(CAMINHO_CONFIGURACAO, 'utf-8');
    return JSON.parse(conteudo);
  } catch (erro) {
    return { pastaBase: null };
  }
}
function salvarConfiguracao(configuracao) {
  fs.writeFileSync(CAMINHO_CONFIGURACAO, JSON.stringify(configuracao, null, 2));
}

let configuracao = carregarConfiguracao();

// Verifica se um caminho está dentro da pasta permitida para escrita (o "quarto" do Hermis)
function caminhoPermitidoParaEscrita(caminho) {
  if (!configuracao.pastaBase) {
    return false;
  }

  const caminhoResolvido = path.resolve(caminho);
  const pastaBaseResolvida = path.resolve(configuracao.pastaBase);

  return caminhoResolvido === pastaBaseResolvida ||
         caminhoResolvido.startsWith(pastaBaseResolvida + path.sep);
}

// Controle de custo da OpenAI
const ORCAMENTO_OPENAI = 5.00; // dólares
const PRECO_ENTRADA_POR_MILHAO = 0.25; // US$ por 1 milhão de tokens de entrada
const PRECO_SAIDA_POR_MILHAO = 2.00;   // US$ por 1 milhão de tokens de saída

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

function carregarHistorico() {
  try {
    const conteudo = fs.readFileSync(CAMINHO_HISTORICO, 'utf-8');
    return JSON.parse(conteudo);
  } catch (erro) {
    return [];
  }
}

function salvarHistorico(historico) {
  fs.writeFileSync(CAMINHO_HISTORICO, JSON.stringify(historico, null, 2));
}

let historico = carregarHistorico();

// Definição das ferramentas que a IA pode usar
const ferramentasDisponiveis = [
  {
    type: 'function',
    function: {
      name: 'listar_arquivos',
      description: 'Lista os arquivos e pastas dentro de um caminho específico do computador do usuário.',
      parameters: {
        type: 'object',
        properties: {
          caminho: {
            type: 'string',
            description: 'O caminho completo da pasta a ser listada, ex: C:\\Hermis\\projeto',
          },
        },
        required: ['caminho'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ler_arquivo',
      description: 'Lê e retorna o conteúdo de texto de um arquivo específico do computador do usuário.',
      parameters: {
        type: 'object',
        properties: {
          caminho: {
            type: 'string',
            description: 'O caminho completo do arquivo a ser lido, ex: C:\\Hermis\\projeto\\README.md',
          },
        },
        required: ['caminho'],
      },
    },
  },
    {
    type: 'function',
    function: {
      name: 'escrever_arquivo',
      description: 'Cria um novo arquivo com o conteúdo especificado, ou sobrescreve um arquivo existente se "sobrescrever" for true.',
      parameters: {
        type: 'object',
        properties: {
          caminho: {
            type: 'string',
            description: 'O caminho completo do arquivo a ser criado, ex: C:\\Hermis\\projeto\\teste.txt',
          },
          conteudo: {
            type: 'string',
            description: 'O conteúdo de texto a ser escrito no arquivo.',
          },
          sobrescrever: {
            type: 'boolean',
            description: 'Se true, sobrescreve o arquivo mesmo que já exista. Padrão: false.',
          },
        },
        required: ['caminho', 'conteudo'],
      },
    },
  },
];

// Função de verdade que executa a listagem de arquivos
function listarArquivos(caminho) {
  try {
    const itens = fs.readdirSync(caminho, { withFileTypes: true });
    return itens.map((item) => {
      return (item.isDirectory() ? '[pasta] ' : '[arquivo] ') + item.name;
    });
  } catch (erro) {
    return [`Erro ao acessar a pasta: ${erro.message}`];
  }
}

// Função de verdade que executa a leitura de um arquivo
function lerArquivo(caminho) {
  try {
    const conteudo = fs.readFileSync(caminho, 'utf-8');

    const LIMITE_CARACTERES = 5000;
    if (conteudo.length > LIMITE_CARACTERES) {
      return conteudo.slice(0, LIMITE_CARACTERES) + '\n\n[... conteúdo cortado, arquivo muito grande ...]';
    }

    return conteudo;
  } catch (erro) {
    return `Erro ao ler o arquivo: ${erro.message}`;
  }
}

function escreverArquivo(caminho, conteudo, sobrescrever) {
  if (!caminhoPermitidoParaEscrita(caminho)) {
    return `Não posso escrever em "${caminho}". Eu só tenho permissão para criar ou modificar arquivos dentro do meu próprio espaço: ${configuracao.pastaBase || '(ainda não configurado)'}`;
  }

  try {
    const jaExiste = fs.existsSync(caminho);

    if (jaExiste && !sobrescrever) {
      return `O arquivo "${caminho}" já existe. Para sobrescrevê-lo, peça explicitamente para sobrescrever.`;
    }

    const pasta = path.dirname(caminho);
    fs.mkdirSync(pasta, { recursive: true });

    fs.writeFileSync(caminho, conteudo, 'utf-8');

    return `Arquivo "${caminho}" ${jaExiste ? 'sobrescrito' : 'criado'} com sucesso.`;
  } catch (erro) {
    return `Erro ao escrever o arquivo: ${erro.message}`;
  }
}


// Permite que o frontend converse com este backend
app.use(cors());

// Permite que o backend entenda JSON enviado pelo frontend
app.use(express.json());

// Rota de teste - só para confirmar que o servidor está de pé
app.get('/api/status', (req, res) => {
  res.json({ status: 'Hermis backend está funcionando!' });
});

// Rota que conversa com a OpenAI
app.post('/api/chat/openai', async (req, res) => {
  try {
    const mensagemUsuario = req.body.mensagem;

    // Monta a conversa inteira (histórico + nova mensagem) para dar contexto à IA
    const mensagensParaEnviar = [
      ...historico,
      { role: 'user', content: mensagemUsuario }
    ];

    let resposta = await openai.chat.completions.create({
      model: 'gpt-5-mini',
      messages: mensagensParaEnviar,
      tools: ferramentasDisponiveis,
    });

    let mensagemResposta = resposta.choices[0].message;
    let tentativas = 0;

    // Repete enquanto a IA continuar pedindo ferramentas (até um limite de segurança)
    while (mensagemResposta.tool_calls && tentativas < 5) {
      tentativas++;

      mensagensParaEnviar.push({
        role: 'assistant',
        content: mensagemResposta.content || '',
        tool_calls: mensagemResposta.tool_calls,
      });

      for (const chamada of mensagemResposta.tool_calls) {
        const argumentos = JSON.parse(chamada.function.arguments);
        let resultado;

        if (chamada.function.name === 'listar_arquivos') {
          resultado = listarArquivos(argumentos.caminho);
        } else if (chamada.function.name === 'ler_arquivo') {
          resultado = lerArquivo(argumentos.caminho);
        } else if (chamada.function.name === 'escrever_arquivo') {
          resultado = escreverArquivo(argumentos.caminho, argumentos.conteudo, argumentos.sobrescrever || false);
        } else {
          resultado = 'Ferramenta desconhecida';
        }
        mensagensParaEnviar.push({
          role: 'tool',
          tool_call_id: chamada.id,
          content: JSON.stringify(resultado),
        });
      }

      resposta = await openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: mensagensParaEnviar,
        tools: ferramentasDisponiveis,
      });

      mensagemResposta = resposta.choices[0].message;
    }

    const textoResposta = mensagemResposta.content || 'Desculpe, não consegui gerar uma resposta.';

    // Calcula o custo real dessa mensagem (apenas da última chamada à API)
    const tokensEntrada = resposta.usage.prompt_tokens;
    const tokensSaida = resposta.usage.completion_tokens;

    const custoEntrada = (tokensEntrada / 1000000) * PRECO_ENTRADA_POR_MILHAO;
    const custoSaida = (tokensSaida / 1000000) * PRECO_SAIDA_POR_MILHAO;
    const custoMensagem = custoEntrada + custoSaida;

    gastos.openai += custoMensagem;
    salvarGastos(gastos);

    // Salva a mensagem do usuário e a resposta da IA no histórico
    historico.push({ role: 'user', content: mensagemUsuario });
    historico.push({ role: 'assistant', content: textoResposta });
    salvarHistorico(historico);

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

// Rota que devolve o histórico de conversa salvo
app.get('/api/historico', (req, res) => {
  res.json({ historico });
});
// Rota que informa se o Hermis já tem um "quarto" configurado
app.get('/api/configuracao', (req, res) => {
  res.json({ pastaBase: configuracao.pastaBase });
});

// Rota que salva o "quarto" escolhido
app.post('/api/configurar-pasta', (req, res) => {
  const pasta = req.body.pasta;

  try {
    // Cria a pasta se ela ainda não existir
    fs.mkdirSync(pasta, { recursive: true });

    configuracao.pastaBase = pasta;
    salvarConfiguracao(configuracao);

    res.json({ sucesso: true, pastaBase: pasta });
  } catch (erro) {
    res.status(400).json({ sucesso: false, erro: erro.message });
  }
});
const PORTA = process.env.PORT || 3000;

app.listen(PORTA, () => {
  console.log(`Hermis backend rodando em http://localhost:${PORTA}`);
});