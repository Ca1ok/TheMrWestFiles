// Game rules live here. `g` is the Game object: on, emit, find, tagged, spawn, remove, add, message, sound, burst, save, restore.
export default (g) => {
  g.on('start', () => g.message('Collect the 5 coins!'));
  g.on('collect', () => { if (g.vars.score >= 5) { g.sound('win'); g.message('You win!', 6); } });
};
