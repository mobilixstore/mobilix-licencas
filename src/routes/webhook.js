const express = require('express')
const router = express.Router()
const { MercadoPagoConfig, Payment } = require('mercadopago')
const db = require('../config/database')
const { getPlano } = require('../config/planos')
const { gerarChaveLicenca } = require('../utils/gerarChave')
const { enviarEmailLicenca } = require('../utils/enviarEmail')
const { processarPagamentoTomCerto } = require('../utils/tomcerto')
const { processarPagamentoMobilix } = require('../utils/mobilix')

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

    // MobilixStore: licença anual (a mesma função é usada pelo Pix da vitrine)
    const r = await processarPagamentoMobilix({ idPagamento, email, plano: getPlano(planoId) })
    if (!r.nova) return res.status(200).send('ja processado')
    res.status(200).send('ok')
  } catch (err) {
    console.error('Erro ao processar webhook:', err.message)
    res.status(200).send('erro tratado')
  }
})

module.exports = router
