const { Alert } = require('react-native');
const native = require('../confirm');
const web = require('../confirm.web');

const question = { title: 'Excluir?', message: 'Não volta.', confirmLabel: 'Excluir', destructive: true };

test('no celular, confirmar é true; cancelar ou dispensar é false', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const answer = async reply => {
    alert.mockImplementationOnce((title, message, buttons, options) => reply(buttons, options));
    return native.confirm(question);
  };
  expect(await answer(([, yes]) => { expect(yes).toMatchObject({ text: 'Excluir', style: 'destructive' }); yes.onPress(); })).toBe(true);
  expect(await answer(([no]) => no.onPress())).toBe(false);
  expect(await answer((_, options) => { expect(options.cancelable).toBe(true); options.onDismiss(); })).toBe(false);
});

test('na web, usa a caixa do navegador', async () => {
  const previous = window.confirm;
  window.confirm = jest.fn(() => true);
  expect(await web.confirm(question)).toBe(true);
  expect(window.confirm).toHaveBeenCalledWith('Excluir?\n\nNão volta.');
  window.confirm = previous;
});
