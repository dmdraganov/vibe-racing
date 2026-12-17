import { connect } from './game.ts';

const status = document.querySelector('output')!;
connect(status).catch((error) => {
  console.error(error);
  status.value = 'Лобби недоступно. Обновите страницу.';
});
