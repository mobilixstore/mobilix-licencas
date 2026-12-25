// MobilixStore: licenca anual. Usado pelo aviso do Mercado Pago (webhook) e pela consulta do Pix da vitrine.
// Cada pagamento e processado uma vez so; renovacao (mesmo e-mail com licenca anual ativa) soma os dias na MESMA chave.
const db = require('../config/database')
const { gerarChaveLicenca } = require('./gerarChave')
const { enviarEmailLicenca } = require('./enviarEmail')

async function processarPagamentoMobilix({ idPagamento, email, plano }) {
  const [marcado] = await db.query(
    'INSERT INTO pagamentos_processados (id_pagamento, plano_id) VALUES (?, ?) ON CONFLICT (id_pagamento) DO NOTHING RETURNING id_pagamento',
    [idPagamento, plano.id]
  )
  if (marcado.length === 0) return { nova: false }
  const [existente] = await db.query('SELECT id FROM licencas WHERE id_pagamento = ?', [idPagamento])
  if (existente.length > 0) return { nova: false }

  const nomeCliente = email.split('@')[0] || 'Cliente'
  const dias = plano.dias || 365
  // Licencas antigas (sem data de vencimento) nao entram aqui: elas continuam sem vencer.
  const [atuais] = await db.query(
    "SELECT * FROM licencas WHERE produto = 'mobilixstore' AND LOWER(email_cliente) = LOWER(?) AND status = 'ativa' AND expira_em IS NOT NULL ORDER BY id DESC LIMIT 1",
    [email]
  )
  let licenca
  if (atuais.length > 0) {
    const [r] = await db.query(
      `UPDATE licencas SET plano_id = ?, maquinas_permitidas = GREATEST(maquinas_permitidas, ?),
         expira_em = GREATEST(expira_em, NOW()) + make_interval(days => ?::int)
       WHERE id = ? RETURNING *`,
      [plano.id, plano.maquinas, dias, atuais[0].id]
    )
    licenca = r[0]
  } else {
    const [r] = await db.query(
      `INSERT INTO licencas (chave, email_cliente, nome_cliente, plano_id, maquinas_permitidas, id_pagamento, status, produto, expira_em)
       VALUES (?, ?, ?, ?, ?, ?, 'ativa', 'mobilixstore', NOW() + make_interval(days => ?::int)) RETURNING *`,
      [gerarChaveLicenca(), email, nomeCliente, plano.id, plano.maquinas, idPagamento, dias]
    )
    licenca = r[0]
  }
  await db.query('UPDATE pagamentos_processados SET licenca_id = ? WHERE id_pagamento = ?', [licenca.id, idPagamento])

  const linkDownload = process.env.LINK_DOWNLOAD_SISTEMA || 'https://mobilixsaas.com.br/download'
  await enviarEmailLicenca({ destinatario: email, nomeCliente, chaveLicenca: licenca.chave, plano, linkDownload })
  console.log('Licença gerada e enviada com sucesso:', licenca.chave, 'para', email)
  return { nova: true, chave: licenca.chave }
}

module.exports = { processarPagamentoMobilix }
