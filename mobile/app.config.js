/**
 * O app.json é a configuração. APP_VARIANT=teste gera um app separado, que convive no aparelho com
 * o de verdade sem tocar nos dados dele. O login com Google não funciona nessa variante.
 */
module.exports = ({ config }) => (process.env.APP_VARIANT !== 'teste' ? config : {
  ...config,
  name: 'PressãoViva Teste',
  scheme: 'pressaoarterialteste',
  android: { ...config.android, package: 'com.pressaoarterial.app.teste' },
});
