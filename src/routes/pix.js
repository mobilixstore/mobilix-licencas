// Pix automático (Tom Certo): gera o QR Code na hora, o app acompanha o pagamento
// e, quando aprova, recebe a chave para ativar sozinho (a chave também vai por e-mail).
const express = require('express')
const crypto = require('crypto')
const router = express.Router()
const { MercadoPagoConfig, Payment } = require('mercadopago')
const db = require('../config/database')
const { getPlanoExato } = require('../config/planos')
const { processarPagamentoTomCerto } = require('../utils/tomcerto')
const { processarPagamentoMobilix } = require('../utils/mobilix')

const client = new MercadoPagoConfig({ accessToken: process.env.MP_ACCESS_TOKEN })
const URL_NOTIFICACAO = 'https://mobilix-licencas-nkce.onrender.com/webhook/mercadopago'

// "Senha" do pagamento: só quem gerou o Pix consegue consultar e receber a chave
function segredoDe(idPagamento) {
  const base = process.env.PIX_SEGREDO || process.env.MP_ACCESS_TOKEN || 'tomcerto'
  return crypto.createHmac('sha256', base).update('pix|' + idPagamento).digest('hex').slice(0, 32)
}
function confere(id, segredo) {
  const certo = segredoDe(id)
  return typeof segredo === 'string' && segredo.length === certo.length && crypto.timingSafeEqual(Buffer.from(segredo), Buffer.from(certo))
}

router.post('/criar', async (req, res) => {
  try {
    const plano = getPlanoExato(req.body?.planoId)
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!plano) return res.status(400).json({ erro: 'Escolha um plano.' })
    const ehTomCerto = plano.produto === 'tomcerto'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'Informe um e-mail válido: a chave chega nele.' })

    const expira = new Date(Date.now() + 30 * 60000)
    const pagamento = await new Payment(client).create({
      body: {
        transaction_amount: plano.preco,
        description: plano.nome,
        payment_method_id: 'pix',
        payer: { email },
        metadata: { plano_id: plano.id, email_cliente: email },
        notification_url: URL_NOTIFICACAO,
        date_of_expiration: expira.toISOString().replace('Z', '-00:00'),
        statement_descriptor: ehTomCerto ? 'TOMCERTO' : 'MOBILIX',
      },
      requestOptions: { idempotencyKey: crypto.randomUUID() },
    })
    const dados = pagamento.point_of_interaction?.transaction_data || {}
    if (!dados.qr_code) throw new Error('Mercado Pago não devolveu o QR Code do Pix')
    res.json({
      id: String(pagamento.id),
      segredo: segredoDe(String(pagamento.id)),
      valor: plano.preco,
      plano: plano.nome,
      copiaECola: dados.qr_code,
      qrCodeBase64: dados.qr_code_base64,
      expiraEm: pagamento.date_of_expiration || expira.toISOString(),
    })
  } catch (err) {
    const detalhe = [err.message, err.error, err.status, err.cause && JSON.stringify(err.cause)].filter(Boolean).join(' | ').slice(0, 300)
    console.error('Erro ao criar Pix:', detalhe)
    res.status(500).json({ erro: 'Não foi possível gerar o Pix agora. Tente de novo ou pague com cartão.', detalhe })
  }
})

// O app pergunta a cada poucos segundos. Quando aprova, cria/renova a licença (se o aviso
// do Mercado Pago ainda não chegou) e devolve a chave só para quem tem o "segredo".
router.post('/status', async (req, res) => {
  const id = String(req.body?.id || '')
  if (!/^\d{5,20}$/.test(id) || !confere(id, req.body?.segredo)) return res.status(404).json({ erro: 'Pagamento não encontrado.' })
  try {
    const p = await new Payment(client).get({ id })
    if (p.status !== 'approved') return res.json({ status: p.status })
    const plano = getPlanoExato(p.metadata?.plano_id)
    const email = String(p.metadata?.email_cliente || p.payer?.email || '').trim()
    if (plano?.produto === 'tomcerto' && email.includes('@')) {
      try { await processarPagamentoTomCerto({ idPagamento: id, email, plano }) } catch (e) { console.error('Pix aprovado, erro ao processar:', e.message) }
    }
    // MobilixStore: cria a licenca e manda o e-mail (se o aviso do Mercado Pago ainda nao chegou)
    if (plano && plano.produto !== 'tomcerto') {
      if (!email.includes('@')) return res.json({ status: 'approved', pronto: false })
      try {
        await processarPagamentoMobilix({ idPagamento: id, email, plano })
        const [pp] = await db.query('SELECT licenca_id FROM pagamentos_processados WHERE id_pagamento = ?', [id])
        return res.json({ status: 'approved', pronto: !!(pp[0] && pp[0].licenca_id) })
      } catch (e) {
        console.error('Pix MobilixStore aprovado, erro ao processar:', e.message)
        return res.json({ status: 'approved', pronto: false })
      }
    }
    const [l] = await db.query(
      'SELECT l.chave, l.expira_em FROM pagamentos_processados p JOIN licencas l ON l.id = p.licenca_id WHERE p.id_pagamento = ?',
      [id]
    )
    if (!l[0]) return res.json({ status: 'approved', pronto: false })
    res.json({ status: 'approved', pronto: true, chave: l[0].chave, expiraEm: new Date(l[0].expira_em).toISOString() })
  } catch (err) {
    console.error('Erro ao consultar Pix:', err.message)
    res.status(503).json({ erro: 'Não foi possível consultar agora.' })
  }
})

module.exports = router
