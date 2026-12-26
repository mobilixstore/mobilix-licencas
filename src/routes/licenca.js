const express = require('express')
const router = express.Router()
const db = require('../config/database')

router.post('/ativar', async (req, res) => {
  const { chave, idMaquina, nomeMaquina } = req.body

  if (!chave || !idMaquina) {
    return res.status(400).json({ erro: 'Chave de licença e identificação da máquina são obrigatórias.' })
  }

  try {
    const [licencas] = await db.query('SELECT * FROM licencas WHERE chave = ?', [chave.trim().toUpperCase()])

    if (licencas.length === 0) {
      return res.status(404).json({ erro: 'Chave de licença não encontrada. Verifique se digitou corretamente.' })
    }

    const licenca = licencas[0]

    if (licenca.status !== 'ativa') {
      return res.status(403).json({ erro: 'Esta licença está bloqueada. Entre em contato com a Mobilix.' })
    }

    // Licença anual: se tiver data de vencimento e já passou, não ativa. Licenças antigas (sem data) não vencem.
    if (licenca.expira_em && new Date(licenca.expira_em) <= new Date()) {
      return res.status(403).json({ erro: 'Esta licença venceu. Renove o MobilixStore com o mesmo e-mail da compra para continuar usando a mesma chave.' })
    }

    const [maquinas] = await db.query(
      'SELECT * FROM licencas_maquinas WHERE licenca_id = ? AND id_maquina = ?',
      [licenca.id, idMaquina]
    )

    if (maquinas.length > 0) {
      return res.json({
        sucesso: true,
        mensagem: 'Licença já ativada nesta máquina.',
        cliente: licenca.nome_cliente,
        plano: licenca.plano_id,
      })
    }

    const [contagem] = await db.query(
      'SELECT COUNT(*) as total FROM licencas_maquinas WHERE licenca_id = ?',
      [licenca.id]
    )
    const maquinasUsadas = contagem[0].total

    if (maquinasUsadas >= licenca.maquinas_permitidas) {
      return res.status(403).json({
        erro: `Esta licença já está sendo usada no limite de ${licenca.maquinas_permitidas} computador(es). Para liberar mais máquinas, entre em contato com a Mobilix.`,
      })
    }

    await db.query(
      'INSERT INTO licencas_maquinas (licenca_id, id_maquina, nome_maquina) VALUES (?, ?, ?)',
      [licenca.id, idMaquina, nomeMaquina || 'Computador']
    )

    res.json({
      sucesso: true,
      mensagem: 'Licença ativada com sucesso!',
      cliente: licenca.nome_cliente,
      plano: licenca.plano_id,
    })
  } catch (err) {
    console.error('Erro ao ativar licença:', err.message)
    res.status(500).json({ erro: 'Erro interno ao validar a licença. Tente novamente.' })
  }
})

router.post('/verificar', async (req, res) => {
  const { chave, idMaquina } = req.body

  try {
    const [licencas] = await db.query('SELECT * FROM licencas WHERE chave = ?', [chave])
    if (licencas.length === 0 || licencas[0].status !== 'ativa') {
      return res.json({ valida: false })
    }
    // Licença anual vencida deixa de valer (licenças antigas, sem data, continuam valendo)
    if (licencas[0].expira_em && new Date(licencas[0].expira_em) <= new Date()) {
      return res.json({ valida: false, motivo: 'vencida', expiraEm: new Date(licencas[0].expira_em).toISOString() })
    }

    const [maquinas] = await db.query(
      'SELECT * FROM licencas_maquinas WHERE licenca_id = ? AND id_maquina = ?',
      [licencas[0].id, idMaquina]
    )

    res.json({ valida: maquinas.length > 0 })
  } catch (err) {
    res.json({ valida: true, offline: true })
  }
})

// ======================= Tom Certo =======================
// Licença com validade (expira_em) e até N aparelhos. Não mexe nas rotas do MobilixStore acima.
const { enviarEmailTomCerto, criarTesteTomCerto } = require('../utils/tomcerto')

function respostaTomCerto(licenca) {
  return {
    valida: true,
    plano: licenca.plano_id,
    expiraEm: new Date(licenca.expira_em).toISOString(),
    aparelhos: licenca.maquinas_permitidas,
  }
}
function chaveLimpa(c) { return String(c || '').trim().toUpperCase().replace(/\s+/g, '') }
function aparelhoValido(id) { return typeof id === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(id) }

async function buscarTomCerto(chave) {
  const [l] = await db.query("SELECT * FROM licencas WHERE chave = ? AND produto = 'tomcerto'", [chave])
  return l[0] || null
}
function problema(licenca) {
  if (!licenca) return [404, 'Chave não encontrada. Confira se digitou igual ao e-mail (começa com TOMC-).']
  if (licenca.status !== 'ativa') return [403, 'Esta chave está bloqueada. Fale com a Mobilix.']
  if (!licenca.expira_em || new Date(licenca.expira_em) <= new Date()) return [403, licenca.plano_id === 'tomcerto-teste' ? 'Seu teste grátis de 7 dias terminou. Assine o Tom Certo com o mesmo e-mail para continuar usando a mesma chave.' : 'Esta chave venceu. Renove o Tom Certo Pro com o mesmo e-mail para continuar usando a mesma chave.']
  return null
}

router.post('/tomcerto/ativar', async (req, res) => {
  const chave = chaveLimpa(req.body?.chave)
  const { idMaquina, nomeMaquina } = req.body || {}
  if (!chave || !aparelhoValido(idMaquina)) return res.status(400).json({ erro: 'Informe a chave do Tom Certo Pro.' })
  try {
    const licenca = await buscarTomCerto(chave)
    const p = problema(licenca)
    if (p) return res.status(p[0]).json({ erro: p[1] })
    const [ja] = await db.query('SELECT id FROM licencas_maquinas WHERE licenca_id = ? AND id_maquina = ?', [licenca.id, idMaquina])
    if (ja.length === 0) {
      const [c] = await db.query('SELECT COUNT(*) AS total FROM licencas_maquinas WHERE licenca_id = ?', [licenca.id])
      if (Number(c[0].total) >= licenca.maquinas_permitidas) {
        // O dono da chave pode desconectar os outros aparelhos e entrar neste (até 3 vezes a cada 30 dias)
        const [t] = await db.query("SELECT COUNT(*) AS total FROM trocas_aparelho_tomcerto WHERE licenca_id = ? AND criado_em > NOW() - INTERVAL '30 days'", [licenca.id])
        const podeTrocar = Number(t[0].total) < 3
        if (!req.body?.substituir || !podeTrocar) {
          return res.status(403).json({
            erro: podeTrocar
              ? `Esta chave já está ativa em ${licenca.maquinas_permitidas} aparelhos.`
              : `Esta chave já está ativa em ${licenca.maquinas_permitidas} aparelhos e já trocou de aparelho 3 vezes neste mês. Fale com a Mobilix.`,
            podeTrocar
          })
        }
        await db.query('DELETE FROM licencas_maquinas WHERE licenca_id = ?', [licenca.id])
        await db.query('INSERT INTO trocas_aparelho_tomcerto (licenca_id) VALUES (?)', [licenca.id])
      }
      await db.query('INSERT INTO licencas_maquinas (licenca_id, id_maquina, nome_maquina) VALUES (?, ?, ?)', [licenca.id, idMaquina, String(nomeMaquina || 'Aparelho').slice(0, 150)])
    }
    res.json({ sucesso: true, ...respostaTomCerto(licenca) })
  } catch (err) {
    console.error('Erro ao ativar Tom Certo:', err.message)
    res.status(500).json({ erro: 'Erro ao ativar a chave. Tente de novo em instantes.' })
  }
})

router.post('/tomcerto/verificar', async (req, res) => {
  const chave = chaveLimpa(req.body?.chave)
  const { idMaquina } = req.body || {}
  if (!chave || !aparelhoValido(idMaquina)) return res.status(400).json({ valida: false })
  try {
    const licenca = await buscarTomCerto(chave)
    const p = problema(licenca)
    if (p) return res.json({ valida: false, motivo: p[1] })
    const [m] = await db.query('SELECT id FROM licencas_maquinas WHERE licenca_id = ? AND id_maquina = ?', [licenca.id, idMaquina])
    if (m.length === 0) return res.json({ valida: false, motivo: 'Este aparelho não está ativado com esta chave.' })
    res.json(respostaTomCerto(licenca))
  } catch (err) {
    console.error('Erro ao verificar Tom Certo:', err.message)
    res.status(503).json({ valida: false, erro: 'indisponivel' })
  }
})

// Sair do aparelho: libera a vaga deste aparelho na chave.
router.post('/tomcerto/desativar', async (req, res) => {
  const chave = chaveLimpa(req.body?.chave)
  const { idMaquina } = req.body || {}
  if (!chave || !aparelhoValido(idMaquina)) return res.status(400).json({ erro: 'Dados inválidos.' })
  try {
    const licenca = await buscarTomCerto(chave)
    if (licenca) await db.query('DELETE FROM licencas_maquinas WHERE licenca_id = ? AND id_maquina = ?', [licenca.id, idMaquina])
    res.json({ sucesso: true })
  } catch (err) {
    console.error('Erro ao desativar aparelho Tom Certo:', err.message)
    res.status(500).json({ erro: 'Não foi possível liberar o aparelho agora.' })
  }
})

// Reenvia a chave para o e-mail da compra. A resposta é sempre a mesma (não revela quem comprou).
const pedidosReenvio = new Map()
router.post('/tomcerto/reenviar', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  const generica = { mensagem: 'Se houver uma chave do Tom Certo Pro para este e-mail, ela foi reenviada. Veja também a caixa de spam.' }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'Informe o e-mail usado na compra.' })
  const agora = Date.now()
  const ultimos = (pedidosReenvio.get(email) || []).filter((t) => agora - t < 3600000)
  if (ultimos.length >= 3) return res.json(generica)
  pedidosReenvio.set(email, [...ultimos, agora])
  try {
    const [l] = await db.query(
      "SELECT * FROM licencas WHERE produto = 'tomcerto' AND LOWER(email_cliente) = ? AND status = 'ativa' ORDER BY id DESC LIMIT 1",
      [email]
    )
    if (l[0]) {
      await enviarEmailTomCerto({ destinatario: l[0].email_cliente, nomeCliente: l[0].nome_cliente || 'Cliente', chave: l[0].chave, expiraEm: l[0].expira_em, tipo: 'reenvio' })
    }
  } catch (err) {
    console.error('Erro ao reenviar chave Tom Certo:', err.message)
  }
  res.json(generica)
})

// Teste grátis de 7 dias: cadastro só com e-mail. A chave chega no e-mail com um botão que ativa sozinho.
const pedidosTeste = new Map()
router.post('/tomcerto/teste', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  const { idMaquina } = req.body || {}
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 150) return res.status(400).json({ erro: 'Informe um e-mail válido.' })
  if (!aparelhoValido(idMaquina)) return res.status(400).json({ erro: 'Identificação do aparelho inválida. Recarregue o app.' })
  const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim()
  const agora = Date.now()
  const chaveLimite = ip || email
  const ultimos = (pedidosTeste.get(chaveLimite) || []).filter((t) => agora - t < 3600000)
  if (ultimos.length >= 5) return res.status(429).json({ erro: 'Muitos pedidos seguidos. Tente de novo daqui a 1 hora.' })
  pedidosTeste.set(chaveLimite, [...ultimos, agora])
  try {
    const plano = ['tomcerto-mensal', 'tomcerto-anual'].includes(req.body?.plano) ? req.body.plano : null
    const metodo = ['pix', 'cartao'].includes(req.body?.metodo) ? req.body.metodo : null
    const limpo = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n) || null
    const nome = limpo(req.body?.nome, 120)
    const telefone = String(req.body?.telefone || '').replace(/\D/g, '').slice(0, 13) || null
    const cidade = limpo(req.body?.cidade, 80)
    const uf = /^[A-Z]{2}$/.test(String(req.body?.uf || '')) ? req.body.uf : null
    const r = await criarTesteTomCerto({ email, idMaquina, plano, metodo, nome, telefone, cidade, uf })
    if (r.tipo === 'aparelho') return res.status(409).json({ erro: 'Este aparelho já usou o teste grátis. Assine o Tom Certo para continuar, ou entre com a chave que chegou no seu e-mail.' })
    res.json({ mensagem: r.tipo === 'novo'
      ? `Pronto! Enviamos sua chave de acesso para ${email}. Abra o e-mail e toque em "Entrar no Tom Certo" (veja também o spam).`
      : `Este e-mail já tem cadastro no Tom Certo. Reenviamos a chave para ${email} (veja também o spam).` })
  } catch (err) {
    console.error('Erro ao criar teste Tom Certo:', err.message)
    res.status(500).json({ erro: 'Não foi possível criar o teste agora. Tente de novo em instantes.' })
  }
})

module.exports = router
