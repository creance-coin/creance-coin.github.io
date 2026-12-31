// The pretend purse at the top of the page.
(() => {
  const PER_DAY = 5, MOST = 5;
  const $ = (id) => document.getElementById(id);
  const cells = [...$("cells").children];
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let left = 50, paid = [], cut = false, at = { end: 600, sag: 286 }, frame;

  // The line hangs loose while there are payments left, and pulls straight when there are none.
  function draw(to) {
    cancelAnimationFrame(frame);
    const from = { ...at }, start = performance.now(), time = still.matches ? 1 : 260;
    const step = (now) => {
      const t = Math.min(1, (now - start) / time), k = 1 - (1 - t) ** 3;
      at = { end: from.end + (to.end - from.end) * k, sag: from.sag + (to.sag - from.sag) * k };
      $("cord").setAttribute("d", `M34 34 Q ${(34 + at.end) / 2} ${34 + at.sag} ${at.end} 34`);
      $("ring").setAttribute("cx", at.end + 6);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function show(word) {
    $("sum").textContent = `$${left}`;
    $("word").textContent = word;
    cells.forEach((c, i) => {
      c.textContent = paid[i] ? `$${paid[i]}` : i + 1;
      c.classList.toggle("paid", Boolean(paid[i]));
      c.classList.toggle("cut", cut);
    });
    const room = cut ? 0 : PER_DAY - paid.length;
    draw({ end: cut ? 96 : 600, sag: cut ? 26 : 286 * (room / PER_DAY) });
  }

  function pay(amount) {
    if (cut) return show("in the purse. Refused: the line is cut until you set a new limit.");
    if (amount > MOST) return show(`in the purse. Refused: one payment can’t be more than $${MOST}.`);
    if (paid.length === PER_DAY) return show("in the purse. Refused: no payments left today.");
    left -= amount;
    paid.push(amount);
    const n = PER_DAY - paid.length;
    show(`in the purse. Paid. ${n === 0 ? "None" : n} left today.`);
  }

  const keys = {
    pay: () => pay(4),
    big: () => pay(40),
    day: () => {
      paid = [];
      if (cut || left < 4) (left = 50), (cut = false), show("in the purse. You filled it and set the limit again.");
      else show("in the purse. A new day, and five new payments.");
    },
    recall: () => {
      if (cut) return show("in the purse. You already have it back.");
      const back = left;
      left = 0;
      cut = true;
      show(`in the purse. $${back} is back with you.`);
    },
  };
  $("try").addEventListener("click", (e) => keys[e.target.dataset?.do]?.());
})();
