// Cria uma conta e uma sessão sem passar pelo Google. Só para testes; rode antes de abrir o servidor:
//   DATA_DIR=/pasta/temporaria node test/create-session.js ana@example.com
// Repetir o mesmo e-mail abre outra sessão da mesma conta. O e-mail precisa estar em ALLOWED_EMAILS do servidor.
const [email] = process.argv.slice(2);
// Sem DATA_DIR, o servidor usaria a pasta de dados de verdade.
if (!process.env.DATA_DIR || !email?.includes('@')) {
  console.error('Uso: DATA_DIR=/pasta/temporaria node test/create-session.js email@example.com');
  process.exit(1);
}

const { signIn } = require('../src/db/accounts');
const { closeAll } = require('../src/db/database');

async function main() {
  try {
    const session = await signIn({ sub: `teste:${email.toLowerCase()}`, email, deviceName: 'Teste' });
    console.log(JSON.stringify(session));
  } finally {
    await closeAll();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
