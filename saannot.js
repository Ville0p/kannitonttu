// Sääntösivu: näyttää valitun humalan tason säännöt. Taso pysyy osoitteessa (#selva jne.),
// joten selaimen Takaisin-nappi toimii.
const TASOT = ['selva', 'humaltunut', 'kannissa'];

function nayta() {
  const taso = location.hash.slice(1);
  for (const t of TASOT) document.getElementById(t).hidden = t !== taso;
  for (const a of document.querySelectorAll('.tasot a')) a.classList.toggle('valittu', a.dataset.taso === taso);
  document.querySelector('main').scrollTop = 0;
}

addEventListener('hashchange', nayta);
nayta();
