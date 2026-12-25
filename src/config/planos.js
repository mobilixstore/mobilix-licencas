const PLANOS = {
  // ===== MobilixStore =====
  // Licença anual: vale 365 dias. Comprar de novo com o mesmo e-mail soma 365 dias na mesma chave.
  // Licenças antigas (sem data de vencimento) continuam valendo para sempre.
  basico: {
    id: 'basico',
    nome: 'MobilixStore Básico',
    maquinas: 1,
    dias: 365,
    preco: 297,
    descricao: 'Licença anual para uso em 1 computador',
  },
  pro: {
    id: 'pro',
    nome: 'MobilixStore Pro',
    maquinas: 3,
    dias: 365,
    preco: 497,
    descricao: 'Licença anual para uso em até 3 computadores',
  },
  premium: {
    id: 'premium',
    nome: 'MobilixStore Premium',
    maquinas: 10,
    dias: 365,
    preco: 997,
    descricao: 'Licença anual para uso em até 10 computadores (rede de lojas)',
  },

  // ===== Tom Certo (app para cantores) =====
  // Pagamento único que libera o plano Pro por um período (a conta do Mercado Pago não faz assinatura).
  // Comprar de novo com o mesmo e-mail soma os dias na mesma chave.
  'tomcerto-mensal': {
    id: 'tomcerto-mensal',
    produto: 'tomcerto',
    nome: 'Tom Certo Pro — 30 dias',
    maquinas: 3,
    dias: 30,
    preco: 29.9,
    descricao: 'Tom Certo Pro por 30 dias, em até 3 aparelhos',
  },
  'tomcerto-anual': {
    id: 'tomcerto-anual',
    produto: 'tomcerto',
    nome: 'Tom Certo Pro — 1 ano',
    maquinas: 3,
    dias: 365,
    preco: 238.9,
    descricao: 'Tom Certo Pro por 1 ano, em até 3 aparelhos',
  },
}

function getPlano(id) {
  return PLANOS[id] || PLANOS.basico
}

// Devolve o plano só se existir (sem cair no Básico por engano)
function getPlanoExato(id) {
  return Object.prototype.hasOwnProperty.call(PLANOS, id) ? PLANOS[id] : null
}

module.exports = { PLANOS, getPlano, getPlanoExato }
