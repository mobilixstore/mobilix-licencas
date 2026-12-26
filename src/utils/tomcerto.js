// Licenças do Tom Certo (app para cantores).
// Diferente do MobilixStore: a licença tem validade (expira_em). Comprar de novo com o mesmo
// e-mail soma os dias na mesma chave, então o cliente nunca precisa trocar a chave no app.
const nodemailer = require('nodemailer')
const db = require('../config/database')
const { gerarChaveLicenca } = require('./gerarChave')

const URL_APP = () => (process.env.TOMCERTO_URL || 'https://www.tomcertoapp.com.br').replace(/\/+$/, '')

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
  const teste = tipo === 'teste'
  const titulo = teste ? 'Seu teste grátis do Tom Certo começou!' : tipo === 'renovacao' ? 'Seu Tom Certo Pro foi renovado!' : tipo === 'reenvio' ? 'Aqui está a sua chave do Tom Certo Pro' : 'Seu Tom Certo Pro chegou!'
  const intro = teste
    ? 'Sua conta foi criada. Você tem <strong>7 dias grátis</strong> com tudo do Tom Certo liberado. Toque no botão abaixo para entrar no app — o acesso é ativado sozinho.'
    : tipo === 'renovacao'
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
        <div style="font-size:11px;font-weight:700;color:#6b6f99;text-transform:uppercase;margin-bottom:8px">${teste ? 'Sua chave de acesso' : 'Sua chave do Tom Certo Pro'}</div>
        <div style="font-size:22px;font-weight:900;color:#1b1d3a;letter-spacing:2px;font-family:monospace">${esc(chave)}</div>
        <div style="font-size:12px;color:#6b6f99;margin-top:8px">Válida até <strong>${dataBR(expiraEm)}</strong> · até 3 aparelhos</div>
      </div>
      <div style="text-align:center;margin:28px 0">
        <a href="${app}/#/pro?chave=${encodeURIComponent(chave)}" style="background:#2a2fff;color:#fff;padding:14px 30px;border-radius:10px;text-decoration:none;font-weight:800;display:inline-block">${teste ? 'Entrar no Tom Certo' : 'Abrir o Tom Certo e ativar'}</a>
      </div>
      <div style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;padding:14px;font-size:13px;color:#9A3412">
        <strong>Como ativar:</strong> toque no botão acima em cada aparelho (até 3). Se preferir, abra o Tom Certo, cole a chave em <strong>Já tenho uma chave</strong> e toque em <strong>Ativar</strong>.${teste ? ' Quando o teste acabar, assine com este mesmo e-mail e continue usando a mesma chave.' : ''}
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
    subject: tipo === 'reenvio' ? 'Sua chave do Tom Certo' : '🎤 ' + titulo,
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

// Teste grátis: cria uma chave de 7 dias (um teste por e-mail e um por aparelho).
// Devolve { tipo: 'novo' | 'existente' | 'aparelho' }.
const DIAS_TESTE = 7
async function criarTesteTomCerto({ email, idMaquina, plano = null, metodo = null, nome = null, telefone = null, cidade = null, uf = null }) {
  const [jaEmail] = await db.query(
    "SELECT * FROM licencas WHERE produto = 'tomcerto' AND LOWER(email_cliente) = LOWER(?) AND status = 'ativa' ORDER BY id DESC LIMIT 1",
    [email]
  )
  const [testeEmail] = await db.query('SELECT id FROM testes_tomcerto WHERE LOWER(email) = LOWER(?)', [email])
  if (jaEmail.length > 0 || testeEmail.length > 0) {
    if (jaEmail[0]) {
      const l = jaEmail[0]
      await enviarEmailTomCerto({ destinatario: l.email_cliente, nomeCliente: l.nome_cliente || 'Cliente', chave: l.chave, expiraEm: l.expira_em, tipo: 'reenvio' })
    }
    return { tipo: 'existente' }
  }
  const [jaAparelho] = await db.query('SELECT id FROM testes_tomcerto WHERE id_maquina = ? LIMIT 1', [idMaquina])
  if (jaAparelho.length > 0) return { tipo: 'aparelho' }

  const chave = gerarChaveLicenca('TOMC')
  const nomeCliente = (nome && nome.trim()) || email.split('@')[0] || 'Cliente'
  const [r] = await db.query(
    `INSERT INTO licencas (chave, email_cliente, nome_cliente, plano_id, maquinas_permitidas, status, produto, expira_em)
     VALUES (?, ?, ?, 'tomcerto-teste', 3, 'ativa', 'tomcerto', NOW() + make_interval(days => ?::int)) RETURNING *`,
    [chave, email, nomeCliente, DIAS_TESTE]
  )
  const licenca = r[0]
  const [t] = await db.query(
    'INSERT INTO testes_tomcerto (email, id_maquina, licenca_id, plano_pref, metodo_pref, nome, telefone, cidade, uf) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id',
    [email, idMaquina, licenca.id, plano, metodo, nome, telefone, cidade, uf]
  )
  if (t.length === 0) { // corrida: outro pedido igual chegou junto
    await db.query("UPDATE licencas SET status = 'cancelada' WHERE id = ?", [licenca.id])
    return { tipo: 'existente' }
  }
  await enviarEmailTomCerto({ destinatario: email, nomeCliente, chave, expiraEm: licenca.expira_em, tipo: 'teste' })
  return { tipo: 'novo' }
}

const NOMES_PLANO = { 'tomcerto-mensal': 'Plano Mensal (R$ 29,90 por 30 dias)', 'tomcerto-anual': 'Plano Anual (R$ 238,90 por 1 ano)' }

// Um dia antes do fim do teste: e-mail com o plano e a forma de pagamento que o cliente escolheu no cadastro.
async function lembrarFimDosTestes() {
  const [lista] = await db.query(
    `SELECT t.id, t.email, t.plano_pref, t.metodo_pref, l.expira_em, l.nome_cliente
       FROM testes_tomcerto t JOIN licencas l ON l.id = t.licenca_id
      WHERE t.lembrete_em IS NULL AND l.plano_id = 'tomcerto-teste' AND l.status = 'ativa'
        AND l.expira_em BETWEEN NOW() AND NOW() + INTERVAL '30 hours'`
  )
  for (const t of lista) {
    const plano = NOMES_PLANO[t.plano_pref] ? t.plano_pref : 'tomcerto-mensal'
    const metodo = t.metodo_pref === 'cartao' ? 'cartao' : 'pix'
    const link = `${URL_APP()}/#/pro?plano=${plano}&metodo=${metodo}&email=${encodeURIComponent(t.email)}`
    const html = `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
    <div style="background:linear-gradient(135deg,#2a2fff,#c04dff,#ff3d77);padding:26px;text-align:center;border-radius:12px 12px 0 0">
      <div style="display:inline-block;background:#fff;color:#2a2fff;font-weight:900;font-size:22px;padding:10px 18px;border-radius:12px">♪ Tom Certo</div>
    </div>
    <div style="background:#fff;padding:30px;border:1px solid #E5E7F5;border-top:none">
      <h2 style="color:#1b1d3a;margin-top:0">Olá, ${esc(t.nome_cliente || 'cantor')}! 🎤</h2>
      <p style="color:#374151;line-height:1.6">Seu teste grátis do Tom Certo termina em <strong>${dataBR(t.expira_em)}</strong>.</p>
      <p style="color:#374151;line-height:1.6">No cadastro você escolheu o <strong>${NOMES_PLANO[plano]}</strong>, pagando com <strong>${metodo === 'pix' ? 'Pix' : 'cartão'}</strong>. Para continuar sem parar, é só tocar no botão: o pagamento já abre pronto e a <strong>mesma chave</strong> continua valendo.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${link}" style="background:#ff3d77;color:#fff;padding:14px 30px;border-radius:10px;text-decoration:none;font-weight:800;display:inline-block">Continuar com o ${plano === 'tomcerto-anual' ? 'Plano Anual' : 'Plano Mensal'}</a>
      </div>
      <p style="color:#6b6f99;font-size:12px;text-align:center">Nada é cobrado sozinho: você só paga se tocar no botão e confirmar. Se não quiser continuar, é só ignorar este e-mail.</p>
    </div>
    <div style="text-align:center;padding:16px;color:#9aa0c0;font-size:11px">Mobilix Soluções Digitais · Arame, MA</div>
  </div>`
    try {
      await transporter.sendMail({ from: '"Tom Certo · Mobilix" <' + process.env.GMAIL_USER + '>', to: t.email, subject: 'Seu teste do Tom Certo termina amanhã', html })
      await db.query('UPDATE testes_tomcerto SET lembrete_em = NOW() WHERE id = ?', [t.id])
      console.log('Lembrete de fim de teste enviado para', t.email)
    } catch (e) { console.error('Falha no lembrete do teste:', e.message) }
  }
}

module.exports = { processarPagamentoTomCerto, enviarEmailTomCerto, criarTesteTomCerto, lembrarFimDosTestes, dataBR }
