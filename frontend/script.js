// Aberto direto do disco (file://), o navegador não consegue falar com o backend
if (location.protocol === 'file:') {
  location.replace('http://localhost:3000');
}

// Pega os elementos da página que vamos usar
const campoMensagem = document.getElementById('campo-mensagem');
const botaoEnviar = document.getElementById('botao-enviar');
const divMensagens = document.getElementById('mensagens');
const carregando = document.getElementById('carregando');
const escolhaIA = document.getElementById('escolha-ia');

const NOMES_IAS = { openai: 'OpenAI', claude: 'Claude' };

// Lembra a última IA escolhida
if (NOMES_IAS[localStorage.getItem('ia')]) {
  escolhaIA.value = localStorage.getItem('ia');
}
escolhaIA.addEventListener('change', () => localStorage.setItem('ia', escolhaIA.value));

// Função que adiciona uma mensagem na tela ("ia" é opcional: qual IA respondeu)
function adicionarMensagem(texto, autor, ia) {
  const p = document.createElement('p');
  p.textContent = (autor === 'usuario' ? 'Você: ' : NOMES_IAS[ia] ? `Hermis (${NOMES_IAS[ia]}): ` : 'Hermis: ') + texto;
  divMensagens.appendChild(p);
  divMensagens.scrollTop = divMensagens.scrollHeight;
}

// Busca o gasto atual de cada IA e atualiza as barras
async function atualizarPainel() {
  try {
    const resposta = await fetch('http://localhost:3000/api/usage');
    const dados = await resposta.json();

    for (const ia of Object.keys(NOMES_IAS)) {
      const { configurada, percentual, saldo } = dados[ia];

      document.getElementById('barra-' + ia).style.width = (configurada ? Math.max(0, percentual) : 0) + '%';
      document.getElementById('saldo-' + ia).textContent = configurada
        ? `US$ ${saldo.toFixed(2)} restantes (estimado)`
        : 'Falta a chave no .env';
    }

  } catch (erro) {
    console.error('Erro ao buscar gastos:', erro);
  }
}

// Envia a mensagem para o backend e mostra a resposta
async function enviarMensagem() {
  const texto = campoMensagem.value.trim();
  if (texto === '' || botaoEnviar.disabled) return;

  const ia = escolhaIA.value;
  botaoEnviar.disabled = true;
  adicionarMensagem(texto, 'usuario');
  campoMensagem.value = '';
  carregando.style.display = 'block';

  try {
    const resposta = await fetch('http://localhost:3000/api/chat/' + ia, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mensagem: texto }),
    });

    const dados = await resposta.json();
    // Se deu erro, o backend explica o motivo
    adicionarMensagem(resposta.ok ? dados.resposta : dados.erro, 'ia', ia);

  } catch (erro) {
    console.error('Erro ao falar com o backend:', erro);
    adicionarMensagem('Não consegui falar com o servidor do Hermis. Ele está ligado?', 'ia');
  } finally {
    carregando.style.display = 'none';
    botaoEnviar.disabled = false;
    // A memória termina de atualizar depois da resposta, e também tem custo
    atualizarMemoriaNaTela().then(atualizarPainel);
  }
}

botaoEnviar.addEventListener('click', enviarMensagem);

// Enter também envia a mensagem
campoMensagem.addEventListener('keydown', (evento) => {
  if (evento.key === 'Enter' && !evento.isComposing) enviarMensagem();
});

// Atualiza as barras assim que a página carrega
atualizarPainel();

// Busca o histórico salvo e mostra na tela
async function carregarHistoricoNaTela() {
  try {
    const resposta = await fetch('http://localhost:3000/api/historico');
    const dados = await resposta.json();

    dados.historico.forEach((mensagem) => {
      const autor = mensagem.role === 'user' ? 'usuario' : 'ia';
      adicionarMensagem(mensagem.content, autor, mensagem.ia);
    });

  } catch (erro) {
    console.error('Erro ao carregar histórico:', erro);
  }
}

// Mostra o histórico assim que a página carrega
carregarHistoricoNaTela();

// Preenche uma lista em que cada item tem um botão
function preencherLista(idLista, textos, nomeBotao, aoClicar) {
  const lista = document.getElementById(idLista);
  lista.replaceChildren();

  textos.forEach((texto, indice) => {
    const item = document.createElement('li');
    const botao = document.createElement('button');

    botao.textContent = nomeBotao;
    botao.setAttribute('aria-label', nomeBotao + ': ' + texto);
    botao.addEventListener('click', () => aoClicar(indice));

    item.append(texto, botao);
    lista.appendChild(item);
  });
}

// Mostra as pastas liberadas para leitura
function mostrarPastas(pastas) {
  preencherLista('lista-pastas', pastas, 'Remover', (indice) => mudarPasta('DELETE', pastas[indice]));
}

// Mostra o que o Hermis lembra (resumos mais novos primeiro)
function mostrarMemoria({ preferencias, resumos }) {
  const recentes = [...resumos].reverse();

  preencherLista('lista-preferencias', preferencias, 'Esquecer',
    (indice) => esquecer('preferencia', preferencias[indice]));
  preencherLista('lista-resumos', recentes.map(({ data, texto }) => data + ' - ' + texto), 'Esquecer',
    (indice) => esquecer('resumo', recentes[indice].texto));
}

async function atualizarMemoriaNaTela() {
  try {
    const resposta = await fetch('http://localhost:3000/api/memoria');
    mostrarMemoria(await resposta.json());
  } catch (erro) {
    console.error('Erro ao carregar memória:', erro);
  }
}

async function esquecer(tipo, texto) {
  try {
    const resposta = await fetch('http://localhost:3000/api/memoria', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tipo, texto }),
    });
    mostrarMemoria(await resposta.json());
  } catch (erro) {
    console.error('Erro ao apagar da memória:', erro);
  }
}

atualizarMemoriaNaTela();

// Libera (POST) ou remove (DELETE) uma pasta de leitura
async function mudarPasta(metodo, pasta) {
  const erroPasta = document.getElementById('erro-pasta');
  erroPasta.textContent = '';

  try {
    const resposta = await fetch('http://localhost:3000/api/pastas-leitura', {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pasta }),
    });
    const dados = await resposta.json();

    if (!resposta.ok) {
      erroPasta.textContent = dados.erro;
      return;
    }

    mostrarPastas(dados.pastasLeitura);
    if (metodo === 'POST') document.getElementById('campo-pasta-leitura').value = '';

  } catch (erro) {
    console.error('Erro ao mudar pastas:', erro);
    erroPasta.textContent = 'Não consegui falar com o servidor do Hermis.';
  }
}

document.getElementById('botao-liberar-pasta').addEventListener('click', () => {
  mudarPasta('POST', document.getElementById('campo-pasta-leitura').value.trim());
});

// Verifica se o Hermis já tem um "quarto" configurado
async function verificarConfiguracao() {
  try {
    const resposta = await fetch('http://localhost:3000/api/configuracao');
    const dados = await resposta.json();

    mostrarPastas(dados.pastasLeitura);

    if (!dados.pastaBase) {
      document.getElementById('tela-configuracao').style.display = 'flex';
    }
  } catch (erro) {
    console.error('Erro ao verificar configuração:', erro);
  }
}

// Envia a pasta escolhida para o backend
async function confirmarPasta() {
  const pasta = document.getElementById('campo-pasta').value.trim();
  if (pasta === '') return;

  try {
    const resposta = await fetch('http://localhost:3000/api/configurar-pasta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pasta: pasta }),
    });

    const dados = await resposta.json();

    if (dados.sucesso) {
      document.getElementById('tela-configuracao').style.display = 'none';
    } else {
      alert('Não foi possível usar essa pasta: ' + dados.erro);
    }
  } catch (erro) {
    console.error('Erro ao confirmar pasta:', erro);
  }
}

document.getElementById('botao-confirmar-pasta').addEventListener('click', confirmarPasta);

// Roda a verificação assim que a página carrega
verificarConfiguracao();