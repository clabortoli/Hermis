// Carrega as variáveis do arquivo .env
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const OpenAI = require('openai');
const Anthropic = require('@anthropic-ai/sdk');
const { FORMATO_MEMORIA, mensagensDeContexto, instrucoesDoChat, atualizarMemoria, lerMemoria, esquecer } = require('./memoria');

const app = express();

// Sem chave no .env, o servidor abre normalmente e só avisa quando a IA for usada
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || 'chave-nao-configurada',
});

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || 'chave-nao-configurada',
});

// Caminhos dos arquivos de dados
const CAMINHO_GASTOS = path.join(__dirname, 'gastos.json');
const CAMINHO_HISTORICO = path.join(__dirname, 'historico.json');
const CAMINHO_CONFIGURACAO = path.join(__dirname, 'configuracao.json');

function carregarConfiguracao() {
  const padrao = { pastaBase: null, pastasLeitura: [] };

  try {
    const conteudo = fs.readFileSync(CAMINHO_CONFIGURACAO, 'utf-8');
    return { ...padrao, ...JSON.parse(conteudo) };
  } catch (erro) {
    return padrao;
  }
}

function salvarConfiguracao(configuracao) {
  fs.writeFileSync(CAMINHO_CONFIGURACAO, JSON.stringify(configuracao, null, 2));
}

let configuracao = carregarConfiguracao();

// Compara só o texto dos caminhos. path.relative ignora maiúsculas/minúsculas no
// Windows e funciona com a raiz de um disco (ex: D:\)
function estaDentro(pasta, caminho) {
  const relativo = path.relative(path.resolve(pasta), path.resolve(caminho));

  return relativo !== '..' &&
         !relativo.startsWith('..' + path.sep) &&
         !path.isAbsolute(relativo);
}

// Descobre o endereço verdadeiro de um caminho, seguindo atalhos de pasta.
// Se o arquivo ainda não existe, usa a pasta existente mais próxima.
function caminhoReal(caminho) {
  const absoluto = path.resolve(caminho);

  try {
    return fs.realpathSync.native(absoluto);
  } catch (erro) {
    const pastaAcima = path.dirname(absoluto);
    if (erro.code !== 'ENOENT' || pastaAcima === absoluto) throw erro;
    return path.join(caminhoReal(pastaAcima), path.basename(absoluto));
  }
}

// O texto é conferido primeiro, para nem tocar no disco (ou na rede) fora da pasta.
// Depois confere o endereço verdadeiro, para um atalho não servir de saída.
function caminhoPermitido(pasta, caminho) {
  try {
    return estaDentro(pasta, caminho) && estaDentro(caminhoReal(pasta), caminhoReal(caminho));
  } catch (erro) {
    return false;
  }
}

// Escrita: somente no "quarto" do Hermis
function caminhoPermitidoParaEscrita(caminho) {
  return Boolean(configuracao.pastaBase) && caminhoPermitido(configuracao.pastaBase, caminho);
}

// Leitura: no "quarto" e nas pastas que o usuário liberou
function pastasDeLeitura() {
  return [configuracao.pastaBase, ...configuracao.pastasLeitura].filter(Boolean);
}

function caminhoPermitidoParaLeitura(caminho) {
  return pastasDeLeitura().some((pasta) => caminhoPermitido(pasta, caminho));
}

function avisoLeituraNegada(caminho) {
  return `Não tenho permissão para acessar "${caminho}". Só posso ler dentro de: ${pastasDeLeitura().join(', ') || '(nenhuma pasta liberada)'}. O usuário pode liberar outra pasta na tela do Hermis.`;
}

// Arquivos .env guardam chaves secretas: o conteúdo deles nunca deve ser enviado para a IA
function arquivoSecreto(caminho) {
  return path.basename(caminho).toLowerCase().startsWith('.env');
}

// Controle de custo de cada IA
const ORCAMENTO_OPENAI = 5.00; // dólares
const PRECO_ENTRADA_POR_MILHAO = 0.25; // US$ por 1 milhão de tokens de entrada
const PRECO_SAIDA_POR_MILHAO = 2.00;   // US$ por 1 milhão de tokens de saída

// Se trocar o modelo do Claude, atualize também os preços
const MODELO_CLAUDE = 'claude-opus-5-6';
const ORCAMENTO_CLAUDE = 5.00; // dólares
const PRECOS_CLAUDE = { entrada: 4.00, saida: 20.00, gravarCache: 5.00, lerCache: 0.20 }; // US$ por 1 milhão de tokens

// Modelo mais barato, usado só para resumir a conversa na memória
const MODELO_CLAUDE_MEMORIA = 'claude-haiku-5-5';
const PRECOS_CLAUDE_MEMORIA = { entrada: 0.10, saida: 0.50, gravarCache: 0.125, lerCache: 0.01 };

// Soma o custo de uma chamada à API da OpenAI e salva na hora
function registrarCustoOpenAI(uso) {
  if (!uso) return;

  const custoEntrada = (uso.prompt_tokens / 1000000) * PRECO_ENTRADA_POR_MILHAO;
  const custoSaida = (uso.completion_tokens / 1000000) * PRECO_SAIDA_POR_MILHAO;

  gastos.openai += custoEntrada + custoSaida;
  salvarGastos(gastos);
}

// Soma o custo de uma chamada à API do Claude e salva na hora
function registrarCustoClaude(uso, precos) {
  if (!uso) return;

  gastos.claude += (
    uso.input_tokens * precos.entrada +
    uso.output_tokens * precos.saida +
    (uso.cache_creation_input_tokens || 0) * precos.gravarCache +
    (uso.cache_read_input_tokens || 0) * precos.lerCache
  ) / 1000000;
  salvarGastos(gastos);
}

function carregarGastos() {
  const padrao = { openai: 0, claude: 0 };

  try {
    const conteudo = fs.readFileSync(CAMINHO_GASTOS, 'utf-8');
    return { ...padrao, ...JSON.parse(conteudo) };
  } catch (erro) {
    return padrao;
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

// Máximo de mensagens inteiras enviadas à IA, caso a memória atrase (o histórico completo continua salvo)
const LIMITE_MENSAGENS_CONTEXTO = 40;

// Quantas rodadas de ferramentas a IA pode usar em uma única mensagem
const LIMITE_RODADAS_FERRAMENTAS = 5;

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

// As mesmas ferramentas, no formato que o Claude espera
const ferramentasClaude = ferramentasDisponiveis.map((ferramenta) => ({
  name: ferramenta.function.name,
  description: ferramenta.function.description,
  input_schema: ferramenta.function.parameters,
}));

// Função de verdade que executa a listagem de arquivos
function listarArquivos(caminho) {
  if (!caminhoPermitidoParaLeitura(caminho)) {
    return [avisoLeituraNegada(caminho)];
  }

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
  if (!caminhoPermitidoParaLeitura(caminho)) {
    return avisoLeituraNegada(caminho);
  }

  try {
    // caminhoReal revela o arquivo verdadeiro por trás de atalhos e nomes curtos do Windows
    if (arquivoSecreto(caminho) || arquivoSecreto(caminhoReal(caminho))) {
      return 'Não posso ler arquivos .env, porque eles guardam chaves secretas.';
    }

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

// Executa a ferramenta pedida pela IA e devolve o resultado
function executarFerramenta(nome, argumentos) {
  if (typeof argumentos?.caminho !== 'string') {
    return 'Erro: a ferramenta precisa de um "caminho" em texto.';
  }

  if (nome === 'listar_arquivos') {
    return listarArquivos(argumentos.caminho);
  }
  if (nome === 'ler_arquivo') {
    return lerArquivo(argumentos.caminho);
  }
  if (nome === 'escrever_arquivo') {
    return escreverArquivo(argumentos.caminho, argumentos.conteudo, argumentos.sobrescrever === true);
  }
  return 'Ferramenta desconhecida';
}

// Só aceita páginas abertas neste computador. Sem isso, qualquer site visitado
// no navegador poderia ler o histórico e mandar o Hermis ler arquivos.
const ENDERECO_LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
const ORIGEM_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

app.use((req, res, next) => {
  const origem = req.headers.origin;

  if (!ENDERECO_LOCAL.test(req.headers.host || '') || (origem && !ORIGEM_LOCAL.test(origem))) {
    return res.status(403).json({ erro: 'Acesso permitido apenas a partir deste computador' });
  }
  next();
});

// Permite que o frontend converse com este backend
app.use(cors({ origin: ORIGEM_LOCAL }));

// Entrega a interface em http://localhost:3000
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Permite que o backend entenda JSON enviado pelo frontend
app.use(express.json());

// Rota de teste - só para confirmar que o servidor está de pé
app.get('/api/status', (req, res) => {
  res.json({ status: 'Hermis backend está funcionando!' });
});

// Conversa com a OpenAI, executando as ferramentas que ela pedir, e devolve o texto final
async function conversarComOpenAI(mensagens, instrucoes) {
  mensagens = [{ role: 'system', content: instrucoes }, ...mensagens];

  let resposta = await openai.chat.completions.create({
    model: 'gpt-5-mini',
    messages: mensagens,
    tools: ferramentasDisponiveis,
  });
  registrarCustoOpenAI(resposta.usage);

  let mensagemResposta = resposta.choices[0].message;
  let tentativas = 0;

  // Repete enquanto a IA continuar pedindo ferramentas (até um limite de segurança)
  while (mensagemResposta.tool_calls && tentativas < LIMITE_RODADAS_FERRAMENTAS) {
    tentativas++;

    mensagens.push({
      role: 'assistant',
      content: mensagemResposta.content || '',
      tool_calls: mensagemResposta.tool_calls,
    });

    for (const chamada of mensagemResposta.tool_calls) {
      let argumentos = null;
      try {
        argumentos = JSON.parse(chamada.function.arguments);
      } catch (erro) {
        // Argumentos inválidos: executarFerramenta devolve o erro para a IA corrigir
      }

      mensagens.push({
        role: 'tool',
        tool_call_id: chamada.id,
        content: JSON.stringify(executarFerramenta(chamada.function.name, argumentos)),
      });
    }

    resposta = await openai.chat.completions.create({
      model: 'gpt-5-mini',
      messages: mensagens,
      tools: ferramentasDisponiveis,
      // Na última rodada, obriga a IA a responder em texto em vez de pedir outra ferramenta
      tool_choice: tentativas < LIMITE_RODADAS_FERRAMENTAS ? 'auto' : 'none',
    });
    registrarCustoOpenAI(resposta.usage);

    mensagemResposta = resposta.choices[0].message;
  }

  return mensagemResposta.content;
}

// Conversa com o Claude, executando as ferramentas que ele pedir, e devolve o texto final
async function conversarComClaude(mensagens, instrucoes) {
  for (let rodada = 0; ; rodada++) {
    const resposta = await anthropic.beta.messages.create({
      model: MODELO_CLAUDE,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      system: instrucoes,
      messages: mensagens,
      tools: ferramentasClaude,
      // Na última rodada, obriga a IA a responder em texto em vez de pedir outra ferramenta
      tool_choice: { type: rodada < LIMITE_RODADAS_FERRAMENTAS ? 'auto' : 'none' },
      // Reaproveita o começo da conversa entre as rodadas, o que sai mais barato
      cache_control: { type: 'ephemeral' },
      // Se o modelo recusar o pedido por engano, a API tenta outro modelo sozinha
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    registrarCustoClaude(resposta.usage, PRECOS_CLAUDE);

    if (resposta.stop_reason === 'refusal') {
      return 'O Claude não pode responder a esse pedido.';
    }

    if (resposta.stop_reason !== 'tool_use') {
      const texto = resposta.content
        .filter((bloco) => bloco.type === 'text')
        .map((bloco) => bloco.text)
        .join('');

      return resposta.stop_reason === 'max_tokens' ? texto + '\n\n[... resposta cortada, muito longa ...]' : texto;
    }

    // O conteúdo volta inteiro e sem alterações: a API confere os blocos de raciocínio
    mensagens.push({ role: 'assistant', content: resposta.content });
    mensagens.push({
      role: 'user',
      content: resposta.content
        .filter((bloco) => bloco.type === 'tool_use')
        .map((bloco) => ({
          type: 'tool_result',
          tool_use_id: bloco.id,
          content: JSON.stringify(executarFerramenta(bloco.name, bloco.input)),
        })),
    });
  }
}

// Pede à OpenAI os resumos e preferências de um trecho da conversa
async function extrairMemoriaOpenAI(instrucoes, conteudo) {
  const resposta = await openai.chat.completions.create({
    model: 'gpt-5-mini',
    messages: [{ role: 'system', content: instrucoes }, { role: 'user', content: conteudo }],
    response_format: { type: 'json_schema', json_schema: { name: 'memoria', strict: true, schema: FORMATO_MEMORIA } },
  });
  registrarCustoOpenAI(resposta.usage);

  if (resposta.choices[0].finish_reason !== 'stop') {
    throw new Error(`resumo incompleto (${resposta.choices[0].finish_reason})`);
  }
  return JSON.parse(resposta.choices[0].message.content);
}

// Pede ao Claude os resumos e preferências de um trecho da conversa
async function extrairMemoriaClaude(instrucoes, conteudo) {
  const resposta = await anthropic.messages.create({
    model: MODELO_CLAUDE_MEMORIA,
    max_tokens: 16000,
    system: instrucoes,
    messages: [{ role: 'user', content: conteudo }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: FORMATO_MEMORIA } },
  });
  registrarCustoClaude(resposta.usage, PRECOS_CLAUDE_MEMORIA);

  if (resposta.stop_reason !== 'end_turn') {
    throw new Error(`resumo incompleto (${resposta.stop_reason})`);
  }
  return JSON.parse(resposta.content.find((bloco) => bloco.type === 'text').text);
}

// IAs disponíveis no chat
const IAS = {
  openai: { nome: 'OpenAI', variavelChave: 'OPENAI_API_KEY', orcamento: ORCAMENTO_OPENAI, conversar: conversarComOpenAI, extrairMemoria: extrairMemoriaOpenAI },
  claude: { nome: 'Claude', variavelChave: 'ANTHROPIC_API_KEY', orcamento: ORCAMENTO_CLAUDE, conversar: conversarComClaude, extrairMemoria: extrairMemoriaClaude },
};

// Transforma o erro da API em uma explicação útil para quem está usando
function explicarErro(ia, erro) {
  if (erro.status === 401) return `${ia.nome}: chave inválida. Confira ${ia.variavelChave} no arquivo backend/.env.`;
  if (erro.status === 429) return `${ia.nome}: limite de uso ou créditos atingido. Tente mais tarde ou confira sua conta.`;
  if (erro.status === 400 && /credit balance/i.test(erro.message)) return `${ia.nome}: sua conta da API está sem créditos.`;
  return `${ia.nome}: falha na conversa. Veja o motivo no terminal do servidor.`;
}

// Rota do chat: /api/chat/openai ou /api/chat/claude
app.post('/api/chat/:ia', async (req, res) => {
  const ia = Object.hasOwn(IAS, req.params.ia) ? IAS[req.params.ia] : null;
  const mensagemUsuario = req.body?.mensagem;

  if (!ia) {
    return res.status(404).json({ erro: 'IA desconhecida' });
  }
  if (typeof mensagemUsuario !== 'string' || mensagemUsuario.trim() === '') {
    return res.status(400).json({ erro: 'A mensagem não pode ser vazia' });
  }
  if (!process.env[ia.variavelChave]) {
    return res.status(400).json({ erro: `${ia.nome}: falta a chave. Preencha ${ia.variavelChave} no arquivo backend/.env e reinicie o servidor.` });
  }

  try {
    // Monta a conversa (mensagens recentes + nova mensagem) para dar contexto à IA.
    // O histórico é o mesmo para todas as IAs; o campo "ia" não é enviado.
    const mensagensParaEnviar = [
      ...mensagensDeContexto(historico, LIMITE_MENSAGENS_CONTEXTO).map(({ role, content }) => ({ role, content })),
      { role: 'user', content: mensagemUsuario }
    ];

    const textoResposta = (await ia.conversar(mensagensParaEnviar, instrucoesDoChat())) || 'Desculpe, não consegui gerar uma resposta.';

    // Salva a mensagem do usuário e a resposta da IA no histórico
    historico.push({ role: 'user', content: mensagemUsuario });
    historico.push({ role: 'assistant', content: textoResposta, ia: req.params.ia });
    salvarHistorico(historico);

    res.json({ resposta: textoResposta });

    // Depois de responder, atualiza a memória sem fazer o usuário esperar
    atualizarMemoria(historico, ia.extrairMemoria);

  } catch (erro) {
    console.error(`Erro ao chamar a API (${ia.nome}):`, erro.message);
    res.status(500).json({ erro: explicarErro(ia, erro) });
  }
});

// Rota que informa o gasto estimado de cada IA
app.get('/api/usage', (req, res) => {
  const uso = {};

  for (const [id, ia] of Object.entries(IAS)) {
    const saldoRestante = ia.orcamento - gastos[id];

    uso[id] = {
      configurada: Boolean(process.env[ia.variavelChave]),
      orcamento: ia.orcamento,
      gasto: gastos[id],
      saldo: saldoRestante,
      percentual: (saldoRestante / ia.orcamento) * 100,
    };
  }

  res.json(uso);
});

// Rota que mostra o que o Hermis lembra
app.get('/api/memoria', async (req, res) => {
  res.json(await lerMemoria());
});

// Rota que apaga uma lembrança (tipo: "preferencia" ou "resumo")
app.delete('/api/memoria', async (req, res) => {
  await esquecer(req.body?.tipo, req.body?.texto);
  res.json(await lerMemoria());
});

// Rota que devolve o histórico de conversa salvo
app.get('/api/historico', (req, res) => {
  res.json({ historico });
});
// Rota que informa se o Hermis já tem um "quarto" configurado
app.get('/api/configuracao', (req, res) => {
  res.json({ pastaBase: configuracao.pastaBase, pastasLeitura: configuracao.pastasLeitura });
});

// Rota que libera uma pasta para leitura
app.post('/api/pastas-leitura', (req, res) => {
  const pasta = req.body?.pasta;

  if (typeof pasta !== 'string' || !path.isAbsolute(pasta)) {
    return res.status(400).json({ erro: 'Informe o caminho completo da pasta, ex: C:\\Hermis\\projeto' });
  }

  const pastaResolvida = path.resolve(pasta);

  if (!fs.statSync(pastaResolvida, { throwIfNoEntry: false })?.isDirectory()) {
    return res.status(400).json({ erro: 'Essa pasta não existe' });
  }

  if (!configuracao.pastasLeitura.includes(pastaResolvida)) {
    configuracao.pastasLeitura.push(pastaResolvida);
    salvarConfiguracao(configuracao);
  }
  res.json({ pastasLeitura: configuracao.pastasLeitura });
});

// Rota que tira a permissão de leitura de uma pasta
app.delete('/api/pastas-leitura', (req, res) => {
  configuracao.pastasLeitura = configuracao.pastasLeitura.filter((pasta) => pasta !== req.body?.pasta);
  salvarConfiguracao(configuracao);
  res.json({ pastasLeitura: configuracao.pastasLeitura });
});

// Rota que salva o "quarto" escolhido
app.post('/api/configurar-pasta', (req, res) => {
  const pasta = req.body?.pasta;

  if (typeof pasta !== 'string' || !path.isAbsolute(pasta)) {
    return res.status(400).json({ sucesso: false, erro: 'Informe o caminho completo da pasta, ex: C:\\Hermis\\quarto' });
  }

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

// 127.0.0.1: o servidor só fica acessível neste computador, não na rede
app.listen(PORTA, '127.0.0.1', (erro) => {
  if (erro) {
    console.error('Não foi possível iniciar o servidor:', erro.message);
    process.exit(1);
  }
  console.log(`Hermis backend rodando em http://localhost:${PORTA}`);
});