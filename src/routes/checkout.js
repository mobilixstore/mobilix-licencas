const express = require('express')
const router = express.Router()
const { MercadoPagoConfig, Preference } = require('mercadopago')
const { getPlano, getPlanoExato } = require('../config/planos')

const client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN })

router.post('/criar', async (req, res) => {
  try {
    const { planoId, email } = req.body
    const plano = getPlano(planoId || 'basico')
    const tomCerto = getPlanoExato(planoId)?.produto === 'tomcerto'
    const emailLimpo = String(email || '').trim().toLowerCase()
    if (tomCerto && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      return res.status(400).json({ erro: 'Informe um e-mail válido: a chave do Tom Certo Pro chega por e-mail.' })
    }
    const urlTomCerto = (process.env.TOMCERTO_URL || 'https://tom-certo-production.up.railway.app').replace(/\/+$/, '')

    const preference = new Preference(client)
    const resultado = await preference.create({
      body: {
        items: [
          {
            title: plano.nome,
            description: plano.descricao,
            quantity: 1,
            unit_price: plano.preco,
            currency_id: 'BRL',
          },
        ],
        metadata: {
          plano_id: plano.id, email_cliente: tomCerto ? emailLimpo : (email || ''),
        },
        ...(tomCerto ? { payer: { email: emailLimpo }, statement_descriptor: 'TOMCERTO' } : {}),
        back_urls: tomCerto ? {
          // O app mostra a mensagem certa; a chave só chega por e-mail, depois do pagamento aprovado
          success: urlTomCerto + '/retorno-pagamento?status=aprovado',
          failure: urlTomCerto + '/retorno-pagamento?status=erro',
          pending: urlTomCerto + '/retorno-pagamento?status=pendente',
        } : {
          // O download NUNCA vai aqui: ele so chega por e-mail, depois do pagamento aprovado
          success: 'https://mobilix-vitrine.onrender.com/obrigado.html',
          failure: 'https://mobilix-vitrine.onrender.com/erro-pagamento.html',
          pending: 'https://mobilix-vitrine.onrender.com/pendente.html',
        },
        auto_return: 'approved',
        notification_url: 'https://mobilix-licencas-nkce.onrender.com/webhook/mercadopago',
      },
    })

    res.json({ linkPagamento: resultado.init_point })
  } catch (err) {
    // Mostra o motivo devolvido pelo Mercado Pago (sem nenhuma chave), para achar o problema rápido
    const detalhe = [err.message, err.error, err.status, err.cause && JSON.stringify(err.cause)].filter(Boolean).join(' | ').slice(0, 300)
    console.error('Erro ao criar checkout:', detalhe)
    res.status(500).json({ erro: 'Não foi possível gerar o link de pagamento.', detalhe })
  }
})

module.exports = router