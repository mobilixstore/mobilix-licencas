const express = require('express')
const cors = require('cors')
const dotenv = require('dotenv')

dotenv.config()

const app = express()
app.use(cors())
app.use(express.json())

app.use('/webhook', require('./src/routes/webhook'))
app.use('/licenca', require('./src/routes/licenca'))
app.use('/checkout/pix', require('./src/routes/pix'))
app.use('/checkout', require('./src/routes/checkout'))

app.get('/', (req, res) => {
  res.json({ msg: 'Servidor de Licenças MobilixStore - Mobilix Soluções Digitais' })
})

const PORTA = process.env.PORT || 3002
// Confere o banco (colunas do Tom Certo) e só então liga o servidor
require('./src/config/migrar').migrar()
  .catch((err) => console.error('Aviso: não foi possível conferir o banco:', err.message))
  .finally(() => {
    app.listen(PORTA, () => {
      console.log('Servidor de licenças rodando na porta ' + PORTA)
    })
    // Tom Certo: lembrete por e-mail um dia antes do fim do teste grátis (confere de hora em hora)
    const { lembrarFimDosTestes } = require('./src/utils/tomcerto')
    const lembrar = () => lembrarFimDosTestes().catch((e) => console.error('Lembretes do teste:', e.message))
    setTimeout(lembrar, 60 * 1000)
    setInterval(lembrar, 60 * 60 * 1000)
  })