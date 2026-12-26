// Ajustes no banco que rodam sozinhos quando o servidor liga.
// Só ACRESCENTA colunas e tabelas (nunca apaga nada), então as licenças do MobilixStore continuam iguais.
const db = require('./database')

async function migrar() {
  await db.query("ALTER TABLE licencas ADD COLUMN IF NOT EXISTS produto VARCHAR(30) NOT NULL DEFAULT 'mobilixstore'")
  await db.query('ALTER TABLE licencas ADD COLUMN IF NOT EXISTS expira_em TIMESTAMP NULL')
  // Cada pagamento aprovado só é processado uma vez (o Mercado Pago pode avisar repetido)
  await db.query(`CREATE TABLE IF NOT EXISTS pagamentos_processados (
    id_pagamento VARCHAR(100) PRIMARY KEY,
    licenca_id INT REFERENCES licencas(id) ON DELETE SET NULL,
    plano_id VARCHAR(50),
    processado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`)
  // Teste grátis do Tom Certo: um por e-mail e um por aparelho
  await db.query(`CREATE TABLE IF NOT EXISTS testes_tomcerto (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) NOT NULL UNIQUE,
    id_maquina VARCHAR(80) NOT NULL,
    licenca_id INT REFERENCES licencas(id) ON DELETE SET NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`)
  await db.query('CREATE INDEX IF NOT EXISTS testes_tomcerto_maquina ON testes_tomcerto (id_maquina)')
  // Plano e forma de pagamento escolhidos no cadastro (para lembrar no fim do teste)
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS plano_pref VARCHAR(30) NULL')
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS metodo_pref VARCHAR(10) NULL')
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS lembrete_em TIMESTAMP NULL')
  // Dados básicos do cadastro do teste
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS nome VARCHAR(120) NULL')
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS telefone VARCHAR(15) NULL')
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS cidade VARCHAR(80) NULL')
  await db.query('ALTER TABLE testes_tomcerto ADD COLUMN IF NOT EXISTS uf VARCHAR(2) NULL')
  // Troca de aparelhos do Tom Certo: guarda quando o cliente desconectou os outros aparelhos (limite por mês)
  await db.query(`CREATE TABLE IF NOT EXISTS trocas_aparelho_tomcerto (
    id SERIAL PRIMARY KEY,
    licenca_id INT NOT NULL REFERENCES licencas(id) ON DELETE CASCADE,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`)
  console.log('Banco de licenças conferido (Tom Certo pronto).')
}

module.exports = { migrar }
