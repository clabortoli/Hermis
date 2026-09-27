// Pega os elementos da página que vamos usar
const campoMensagem = document.getElementById('campo-mensagem');
const botaoEnviar = document.getElementById('botao-enviar');
const divMensagens = document.getElementById('mensagens');
const carregando = document.getElementById('carregando');

// Função que adiciona uma mensagem na tela
function adicionarMensagem(texto, autor) {
  const p = document.createElement('p');
  p.textContent = (autor === 'usuario' ? 'Você: ' : 'Hermis: ') + texto;
  divMensagens.appendChild(p);
  divMensagens.scrollTop = divMensagens.scrollHeight;
}

// Busca o gasto atual da OpenAI e atualiza a barra
async function atualizarPainelOpenAI() {
  try {
    const resposta = await fetch('http://localhost:3000/api/usage');
    const dados = await resposta.json();

    const barra = document.getElementById('barra-openai');
    const saldoTexto = document.getElementById('saldo-openai');

    barra.style.width = dados.openai.percentual + '%';
    saldoTexto.textContent = `US$ ${dados.openai.saldo.toFixed(2)} restantes (estimado)`;

  } catch (erro) {
    console.error('Erro ao buscar gasto da OpenAI:', erro);
  }
}

// Envia a mensagem para o backend e mostra a resposta
async function enviarMensagem() {
  const texto = campoMensagem.value.trim();
  if (texto === '') return;

  adicionarMensagem(texto, 'usuario');
  campoMensagem.value = '';
  carregando.style.display = 'block';

  try {
    const resposta = await fetch('http://localhost:3000/api/chat/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mensagem: texto }),
    });

    const dados = await resposta.json();
    adicionarMensagem(dados.resposta, 'ia');
    atualizarPainelOpenAI();

  } catch (erro) {
    console.error('Erro ao falar com o backend:', erro);
    adicionarMensagem('Desculpe, algo deu errado.', 'ia');
  } finally {
    carregando.style.display = 'none';
  }
}

botaoEnviar.addEventListener('click', enviarMensagem);

// Atualiza a barra assim que a página carrega
atualizarPainelOpenAI();