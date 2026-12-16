// Licenças do Tom Certo (app para cantores).
// Diferente do MobilixStore: a licença tem validade (expira_em). Comprar de novo com o mesmo
// e-mail soma os dias na mesma chave, então o cliente nunca precisa trocar a chave no app.
const nodemailer = require('nodemailer')
const db = require('../config/database')
const { gerarChaveLicenca } = require('./gerarChave')

const URL_APP = () => (process.env.TOMCERTO_URL || 'https://tom-certo-production.up.railway.app').replace(/\/+$/, '')

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
})

function dataBR(d) {
  return new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

async function enviarEmailTomCerto({ destinatario, nomeCliente, chave, expiraEm, plano, tipo }) {
  const app = URL_APP()
  const titulo = tipo === 'renovacao' ? 'Seu Tom Certo Pro foi renovado!' : tipo === 'reenvio' ? 'Aqui está a sua chave do Tom Certo Pro' : 'Seu Tom Certo Pro chegou!'
  const intro = tipo === 'renovacao'
    ? `Recebemos o pagamento do <strong>${esc(plano?.nome || 'Tom Certo Pro')}</strong>. Os dias foram somados na <strong>mesma chave</strong> — não precisa fazer nada no app.`
    : tipo === 'reenvio'
      ? 'Você pediu para receber de novo a sua chave do Tom Certo Pro.'
      : `Sua compra do <strong>${esc(plano?.nome || 'Tom Certo Pro')}</strong> foi confirmada. Ative agora no app com a chave abaixo.`
  const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
    <div style="background:linear-gradient(135deg,#2a2fff,#c04dff,#ff3d77);padding:30px;text-align:center;border-radius:12px 12px 0 0">
      <div style="display:inline-block;background:#fff;color:#2a2fff;font-weight:900;font-size:22px;padding:10px 18px;border-radius:12px">♪ Tom Certo</div>
      <p style="color:#fff;margin:12px 0 0;font-size:13px;letter-spacing:1px">DO PLAYBACK NO SEU TOM ATÉ O PALCO</p>
    </div>
    <div style="background:#fff;padding:30px;border:1px solid #E5E7F5;border-top:none">
      <h2 style="color:#1b1d3a;margin-top:0">Olá, ${esc(nomeCliente)}! 🎤</h2>
      <p style="color:#374151;line-height:1.6">${intro}</p>
      <div style="background:#F3F1FF;border-radius:10px;padding:20px;margin:24px 0;text-align:center">
        <div style="font-size:11px;font-weight:700;color:#6b6f99;text-transform:uppercase;margin-bottom:8px">Sua chave do Tom Certo Pro</div>
        <div style="font-size:22px;font-weight:900;color:#1b1d3a;letter-spacing:2px;font-family:monospace">${esc(chave)}</div>
        <div style="font-size:12px;color:#6b6f99;margin-top:8px">Válida até <strong>${dataBR(expiraEm)}</strong> · até 3 aparelhos</div>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${app}/#/pro" style="background:#2a2fff;color:#fff;padding:14px 30px;border-radius:10px;text-decoration:none;font-weight:800;display:inline-block">Abrir o Tom Certo e ativar</a>
      </div>
      <div style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;padding:14px;font-size:13px;color:#9A3412">
        <strong>Como ativar:</strong> abra o Tom Certo, toque em <strong>Seja Pro</strong>, cole a chave em <strong>Já tenho uma chave</strong> e toque em <strong>Ativar</strong>. Faça o mesmo em cada aparelho (até 3).
      </div>
      <p style="color:#6b6f99;font-size:12px;margin-top:28px;text-align:center">
        Guarde este e-mail: a chave é pessoal. Para renovar, compre de novo com este mesmo e-mail que os dias são somados.<br>
        Dúvidas? Responda este e-mail.
      </p>
    </div>
    <div style="text-align:center;padding:16px;color:#9aa0c0;font-size:11px">Mobilix Soluções Digitais · Arame, MA</div>
  </div>`
  await transporter.sendMail({
    from: '"Tom Certo · Mobilix" <' + process.env.GMAIL_USER + '>',
    to: destinatario,
    subject: tipo === 'reenvio' ? 'Sua chave do Tom Certo Pro' : '🎤 ' + titulo,
    html,
  })
}

// Pagamento aprovado de um plano do Tom Certo. Devolve a licença (nova ou renovada) ou null se já foi processado.
async function processarPagamentoTomCerto({ idPagamento, email, plano }) {
  const [marcado] = await db.query(
    'INSERT INTO pagamentos_processados (id_pagamento, plano_id) VALUES (?, ?) ON CONFLICT (id_pagamento) DO NOTHING RETURNING id_pagamento',
    [idPagamento, plano.id]
  )
  if (marcado.length === 0) return null // o Mercado Pago avisou de novo: já foi feito

  const nomeCliente = email.split('@')[0] || 'Cliente'
  const [atuais] = await db.query(
    "SELECT * FROM licencas WHERE produto = 'tomcerto' AND LOWER(email_cliente) = LOWER(?) AND status = 'ativa' ORDER BY id DESC LIMIT 1",
    [email]
  )
  let licenca
  let tipo
  if (atuais.length > 0) {
    const [r] = await db.query(
      `UPDATE licencas SET plano_id = ?, expira_em = GREATEST(COALESCE(expira_em, NOW()), NOW()) + make_interval(days => ?::int)
       WHERE id = ? RETURNING *`,
      [plano.id, plano.dias, atuais[0].id]
    )
    licenca = r[0]
    tipo = 'renovacao'
  } else {
    const chave = gerarChaveLicenca('TOMC')
    const [r] = await db.query(
      `INSERT INTO licencas (chave, email_cliente, nome_cliente, plano_id, maquinas_permitidas, id_pagamento, status, produto, expira_em)
       VALUES (?, ?, ?, ?, ?, ?, 'ativa', 'tomcerto', NOW() + make_interval(days => ?::int)) RETURNING *`,
      [chave, email, nomeCliente, plano.id, plano.maquinas, idPagamento, plano.dias]
    )
    licenca = r[0]
    tipo = 'nova'
  }
  await db.query('UPDATE pagamentos_processados SET licenca_id = ? WHERE id_pagamento = ?', [licenca.id, idPagamento])
  await enviarEmailTomCerto({ destinatario: email, nomeCliente, chave: licenca.chave, expiraEm: licenca.expira_em, plano, tipo })
  return { ...licenca, tipo }
}

module.exports = { processarPagamentoTomCerto, enviarEmailTomCerto, dataBR }
