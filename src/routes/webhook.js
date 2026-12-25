const express = require('express')
const router = express.Router()
const { MercadoPagoConfig, Payment } = require('mercadopago')
const db = require('../config/database')
const { getPlano } = require('../config/planos')
const { gerarChaveLicenca } = require('../utils/gerarChave')
const { enviarEmailLicenca } = require('../utils/enviarEmail')
const { processarPagamentoTomCerto } = require('../utils/tomcerto')

const client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN })

router.post('/mercadopago', async (req, res) => {
  try {
    const { type, data } = req.body

    if (type !== 'payment') {
      return res.status(200).send('ok')
    }

    const paymentClient = new Payment(client)
    const pagamento = await paymentClient.get({ id: data.id })

    if (pagamento.status !== 'approved') {
      return res.status(200).send('ok')
    }

    const email = (pagamento.metadata?.email_cliente || pagamento.payer?.email || '').trim()
    const nomeCliente = email.split('@')[0] || 'Cliente'
    const planoId = pagamento.metadata?.plano_id || 'basico'
    const idPagamento = String(pagamento.id)

    if (!email || !email.includes('@')) {
      console.error('Pagamento aprovado sem email do comprador:', idPagamento)
      return res.status(200).send('ok')
    }

    // Tom Certo: licença com validade, renovação soma dias na mesma chave
    const planoTomCerto = getPlano(planoId)
    if (planoTomCerto.produto === 'tomcerto') {
      const lic = await processarPagamentoTomCerto({ idPagamento, email, plano: planoTomCerto })
      if (lic) console.log('Tom Certo Pro (' + lic.tipo + '):', lic.chave, 'para', email)
      return res.status(200).send(lic ? 'ok' : 'ja processado')
    }

    // MobilixStore: licença anual. Cada pagamento é processado uma vez só (o Mercado Pago pode avisar repetido).
    const plano = getPlano(planoId)
    const [marcado] = await db.query(
      'INSERT INTO pagamentos_processados (id_pagamento, plano_id) VALUES (?, ?) ON CONFLICT (id_pagamento) DO NOTHING RETURNING id_pagamento',
      [idPagamento, plano.id]
    )
    if (marcado.length === 0) {
      return res.status(200).send('ja processado')
    }
    const [existente] = await db.query(
      'SELECT id FROM licencas WHERE id_pagamento = ?',
      [idPagamento]
    )
    if (existente.length > 0) {
      return res.status(200).send('ja processado')
    }

    const dias = plano.dias || 365
    // Renovação: se o mesmo e-mail já tem licença anual ativa, soma os dias na MESMA chave.
    // Licenças antigas (sem data de vencimento) não entram aqui: elas continuam sem vencer.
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
    const chave = licenca.chave

    const linkDownload = process.env.LINK_DOWNLOAD_SISTEMA || 'https://mobilixsaas.com.br/download'

    await enviarEmailLicenca({
      destinatario: email,
      nomeCliente,
      chaveLicenca: chave,
      plano,
      linkDownload,
      expiraEm: licenca.expira_em,
    })

    console.log('Licença gerada e enviada com sucesso:', chave, 'para', email)
    res.status(200).send('ok')
  } catch (err) {
    console.error('Erro ao processar webhook:', err.message)
    res.status(200).send('erro tratado')
  }
})

module.exports = router
